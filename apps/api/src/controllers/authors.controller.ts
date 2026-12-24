import { randomUUID } from 'node:crypto';
import { Request, Response } from 'express';
import { z } from 'zod';
import {
  AuthorArticle,
  AuthorArticlesResponse,
  AuthorChallengeResponse,
  AuthorEarnings,
  AuthorSalesPage,
  AuthorSessionResponse,
  resolvePaperPriceUsdc,
  STELLAR_NETWORK_PASSPHRASE,
} from '@paperpay/shared';
import {
  SALES_PAGE_DEFAULT_LIMIT,
  SALES_PAGE_MAX_LIMIT,
  summarizeEarnings,
  toAuthorSaleDetail,
} from '../services/author-earnings.service';
import { jwtService } from '../services/jwt.service';
import { sep10Service } from '../services/sep10.service';
import { hasUsdcTrustline } from '../services/stellar-account.service';
import { getAuthorStore } from '../store/authors.store';
import { ArticleRecord, ArticleUpdate, getArticleStore } from '../store/articles.store';
import { getPaymentStore } from '../store/payments.store';

// Las entradas externas se validan con zod antes de usarlas (AGENTS.md).
const challengeSchema = z.object({
  wallet: z.string().trim().min(1, 'Falta la wallet.'),
});

const sessionSchema = z.object({
  transaction: z.string().trim().min(1, 'Falta el reto firmado.'),
});

// Topes de tamaño para no aceptar cargas abusivas; el precio se acota aparte.
const createArticleSchema = z.object({
  title: z.string().trim().min(1, 'Falta el título.').max(300),
  authors: z.array(z.string().trim().min(1)).min(1, 'Falta al menos un autor.').max(50),
  abstract: z.string().trim().min(1, 'Falta el resumen.').max(5000),
  publisher: z.string().trim().min(1, 'Falta la editorial.').max(200),
  discipline: z.string().trim().max(120).optional(),
  doi: z.string().trim().max(200).optional(),
  previewSnippet: z.string().trim().min(1, 'Falta la vista previa.').max(2000),
  references: z.array(z.string().trim().min(1)).max(500).default([]),
  priceUsdc: z.number().positive().optional(),
  authorDisplayName: z.string().trim().min(1).max(200).optional(),
});

// Edición: mismos campos que el alta pero todos opcionales; sin PDF ni dueño.
const updateArticleSchema = z.object({
  title: z.string().trim().min(1, 'Falta el título.').max(300).optional(),
  authors: z.array(z.string().trim().min(1)).min(1, 'Falta al menos un autor.').max(50).optional(),
  abstract: z.string().trim().min(1, 'Falta el resumen.').max(5000).optional(),
  publisher: z.string().trim().min(1, 'Falta la editorial.').max(200).optional(),
  discipline: z.string().trim().max(120).optional(),
  doi: z.string().trim().max(200).optional(),
  previewSnippet: z.string().trim().min(1, 'Falta la vista previa.').max(2000).optional(),
  references: z.array(z.string().trim().min(1)).max(500).optional(),
  priceUsdc: z.number().positive().optional(),
});

// Paginación del historial de ventas. Los parámetros llegan como texto en la URL:
// solo se aceptan enteros escritos en dígitos.
const wholeNumber = z.string().regex(/^\d{1,9}$/).transform(Number);
const salesPageSchema = z.object({
  limit: wholeNumber
    .pipe(z.number().min(1).max(SALES_PAGE_MAX_LIMIT))
    .default(String(SALES_PAGE_DEFAULT_LIMIT)),
  offset: wholeNumber.default('0'),
});

// El PDF llega como cuerpo binario crudo; su firma empieza con "%PDF-".
const PDF_MAGIC = Buffer.from('%PDF-');

/** Mapea un artículo guardado a la forma que ve su autor (sin bytes del PDF ni wallet). */
function toAuthorArticle(article: ArticleRecord): AuthorArticle {
  return {
    id: article.id,
    title: article.title,
    authors: article.authors,
    abstract: article.abstract,
    publisher: article.publisher,
    discipline: article.discipline,
    doi: article.doi,
    previewSnippet: article.previewSnippet,
    references: article.references,
    priceUsdc: article.priceUsdc,
    pdfFilename: article.pdfFilename,
    hasPdf: Boolean(article.pdfUploadedAt),
    createdAt: article.createdAt,
  };
}

/** Limpia un nombre de archivo propuesto: solo base, sin rutas, con extensión .pdf. */
function safePdfFilename(raw: unknown, articleId: string): string {
  if (typeof raw !== 'string' || raw.trim() === '') return `${articleId}.pdf`;
  const base = raw.split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
  if (cleaned === '' || cleaned === '.pdf') return `${articleId}.pdf`;
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export class AuthorsController {
  /** Paso 1 del login: devuelve un reto SEP-10 para que la wallet lo firme. */
  public postChallenge(req: Request, res: Response): void {
    const parsed = challengeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_BODY', message: parsed.error.issues[0]?.message ?? 'Cuerpo inválido.' });
      return;
    }

    try {
      const transaction = sep10Service.buildChallenge(parsed.data.wallet);
      const response: AuthorChallengeResponse = {
        transaction,
        networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
      };
      res.status(200).json(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo crear el reto.';
      res.status(400).json({ error: 'INVALID_WALLET', message });
    }
  }

  /** Paso 2: verifica el reto firmado y abre la sesión del autor. */
  public async postSession(req: Request, res: Response): Promise<void> {
    const parsed = sessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_BODY', message: parsed.error.issues[0]?.message ?? 'Cuerpo inválido.' });
      return;
    }

    let wallet: string;
    try {
      ({ wallet } = sep10Service.verifyChallenge(parsed.data.transaction));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'El reto no es válido.';
      res.status(401).json({ error: 'CHALLENGE_INVALID', message });
      return;
    }

    // La wallet de cobro necesita trustline de USDC: sin ella el pago por contrato
    // falla y el autor no cobra (#77, nota de Fer en #83).
    if (!(await hasUsdcTrustline(wallet))) {
      res.status(409).json({
        error: 'NO_TRUSTLINE',
        message: 'La wallet necesita una trustline de USDC para cobrar. Agrégala y vuelve a entrar.',
      });
      return;
    }

    const author = getAuthorStore().findByWallet(wallet);
    const response: AuthorSessionResponse = {
      token: jwtService.issueAuthorToken({ sub: wallet }),
      wallet,
      authorId: author?.id,
      displayName: author?.displayName,
    };
    res.status(200).json(response);
  }

  /**
   * Publica un artículo del autor con sesión (E1/E4). La wallet viene del token
   * (`res.locals.authorWallet`, puesta por requireAuthor). Si esa wallet aún no
   * tiene fila de autor, se crea aquí: la identidad del autor es su wallet, así
   * que el artículo queda ligado a ella y el 98% le llega sin pasos extra.
   */
  public postArticle(req: Request, res: Response): void {
    const parsed = createArticleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_BODY', message: parsed.error.issues[0]?.message ?? 'Cuerpo inválido.' });
      return;
    }

    const wallet = res.locals.authorWallet as string;
    const authorStore = getAuthorStore();
    const author =
      authorStore.findByWallet(wallet) ??
      authorStore.upsert({
        id: randomUUID(),
        wallet,
        displayName: parsed.data.authorDisplayName ?? parsed.data.publisher,
      });

    const article = getArticleStore().create({
      authorId: author.id,
      title: parsed.data.title,
      authors: parsed.data.authors,
      abstract: parsed.data.abstract,
      publisher: parsed.data.publisher,
      discipline: parsed.data.discipline,
      doi: parsed.data.doi,
      previewSnippet: parsed.data.previewSnippet,
      references: parsed.data.references,
      // El precio se acota al rango de micropago aunque venga fuera de banda.
      priceUsdc: resolvePaperPriceUsdc(parsed.data.priceUsdc),
    });

    res.status(201).json(toAuthorArticle(article));
  }

  /**
   * Devuelve el artículo de `:id` solo si existe y es del autor con sesión. Si no,
   * responde 404 o 403 y devuelve `null`: quien llama corta sin volver a validar.
   */
  private requireOwnArticle(req: Request, res: Response): ArticleRecord | null {
    const article = getArticleStore().getById(req.params.id);
    if (!article) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'El artículo no existe.' });
      return null;
    }
    const wallet = res.locals.authorWallet as string;
    const author = getAuthorStore().findByWallet(wallet);
    if (!author || article.authorId !== author.id) {
      res.status(403).json({ error: 'NOT_OWNER', message: 'Este artículo no es tuyo.' });
      return null;
    }
    return article;
  }

  /**
   * Edita los metadatos de un artículo propio (sin tocar el PDF). Campos ausentes
   * se mantienen; `discipline`/`doi` en blanco se borran; el precio se acota.
   */
  public patchArticle(req: Request, res: Response): void {
    const article = this.requireOwnArticle(req, res);
    if (!article) return;

    const parsed = updateArticleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_BODY', message: parsed.error.issues[0]?.message ?? 'Cuerpo inválido.' });
      return;
    }

    const data = parsed.data;
    const patch: ArticleUpdate = {};
    if ('title' in data) patch.title = data.title;
    if ('authors' in data) patch.authors = data.authors;
    if ('abstract' in data) patch.abstract = data.abstract;
    if ('publisher' in data) patch.publisher = data.publisher;
    if ('previewSnippet' in data) patch.previewSnippet = data.previewSnippet;
    if ('references' in data) patch.references = data.references;
    // Opcionales: la clave presente con valor vacío los borra (queda en null).
    if ('discipline' in data) patch.discipline = data.discipline ? data.discipline : undefined;
    if ('doi' in data) patch.doi = data.doi ? data.doi : undefined;
    if ('priceUsdc' in data) patch.priceUsdc = resolvePaperPriceUsdc(data.priceUsdc);

    const updated = getArticleStore().update(article.id, patch);
    res.status(200).json(toAuthorArticle(updated!));
  }

  /** Borra un artículo propio (con su PDF). */
  public deleteArticle(req: Request, res: Response): void {
    const article = this.requireOwnArticle(req, res);
    if (!article) return;
    getArticleStore().delete(article.id);
    res.status(204).send();
  }

  /**
   * Sube (o reemplaza) el PDF de un artículo propio. El cuerpo es el PDF crudo
   * (`Content-Type: application/pdf`), que `express.raw` deja en `req.body` como
   * Buffer. Solo el autor dueño del artículo puede subirlo.
   */
  public putArticlePdf(req: Request, res: Response): void {
    const article = this.requireOwnArticle(req, res);
    if (!article) return;
    const store = getArticleStore();

    const bytes: unknown = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.byteLength === 0) {
      res.status(400).json({ error: 'EMPTY_PDF', message: 'Falta el PDF o el Content-Type no es application/pdf.' });
      return;
    }
    if (!bytes.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      res.status(400).json({ error: 'NOT_A_PDF', message: 'El archivo no es un PDF válido.' });
      return;
    }

    const filename = safePdfFilename(req.query.filename, article.id);
    const updated = store.attachPdf(article.id, bytes, filename);
    res.status(200).json(toAuthorArticle(updated!));
  }

  /** Lista los artículos del autor con sesión, del más reciente al más antiguo. */
  public getMyArticles(_req: Request, res: Response): void {
    const wallet = res.locals.authorWallet as string;
    const author = getAuthorStore().findByWallet(wallet);
    const articles = author ? getArticleStore().listByAuthor(author.id) : [];
    const response: AuthorArticlesResponse = { articles: articles.map(toAuthorArticle) };
    res.status(200).json(response);
  }

  /**
   * Ventas y ganancias del autor con sesión (#92): totales, por artículo y las
   * ventas más recientes con su hash. Solo cuenta pagos ligados a un artículo que
   * el autor tiene hoy; una wallet sin artículos recibe todo en cero.
   */
  public getMyEarnings(_req: Request, res: Response): void {
    const wallet = res.locals.authorWallet as string;
    const author = getAuthorStore().findByWallet(wallet);
    const articles = author ? getArticleStore().listByAuthor(author.id) : [];
    const sales = author ? getPaymentStore().listByAuthor(author.id) : [];
    const response: AuthorEarnings = summarizeEarnings(articles, sales);
    res.status(200).json(response);
  }

  /**
   * Historial de ventas del autor con sesión, de a una página (`limit`, `offset`),
   * la venta más reciente primero. Cuenta las mismas ventas que el resumen de
   * ganancias; `total` dice cuántas hay para saber si quedan más páginas.
   */
  public getMySales(req: Request, res: Response): void {
    const parsed = salesPageSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        error: 'INVALID_QUERY',
        message: `limit va de 1 a ${SALES_PAGE_MAX_LIMIT} y offset es un entero desde 0.`,
      });
      return;
    }

    const { limit, offset } = parsed.data;
    const wallet = res.locals.authorWallet as string;
    const author = getAuthorStore().findByWallet(wallet);
    const store = getPaymentStore();
    const response: AuthorSalesPage = {
      total: author ? store.countByAuthor(author.id) : 0,
      limit,
      offset,
      sales: author ? store.pageByAuthor(author.id, limit, offset).map(toAuthorSaleDetail) : [],
    };
    res.status(200).json(response);
  }
}

export const authorsController = new AuthorsController();
