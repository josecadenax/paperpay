import fs from 'fs';
import path from 'path';
import { PaperFull, PaperPreview, resolvePaperPriceUsdc } from '@paperpay/shared';
import { config } from '../config';
import { ArticleRecord, ArticlePdf, ArticleStore, getArticleStore } from '../store/articles.store';
import { AuthorStore, getAuthorStore } from '../store/authors.store';

/**
 * Artículo tal como vive en el catálogo: todo menos la wallet (que se resuelve),
 * más `authorId`, que es interno y no sale en la respuesta: solo sirve para resolver
 * la wallet de cobro desde la tabla `authors`.
 */
type StoredPaper = Omit<PaperFull, 'publisherWallet'> & { authorId?: string };

/** Ruta de la API que entrega el PDF de un artículo después del pago. */
export function paperPdfPath(id: string): string {
  return `/api/papers/${encodeURIComponent(id)}/pdf`;
}

/**
 * Catálogo público. Junta dos fuentes:
 * - el catálogo del piloto (`data/papers.json`), con el texto en Markdown;
 * - los artículos que suben los autores (tabla `articles`, #87), que entran solo
 *   cuando ya tienen su PDF y se entregan como PDF después del pago.
 * Los artículos de autor se leen de la base en cada consulta: un PDF recién subido
 * aparece sin reiniciar la API.
 */
export class PapersService {
  private papers: Map<string, StoredPaper> = new Map();

  constructor(
    private readonly authorStoreOverride?: AuthorStore,
    private readonly articleStoreOverride?: ArticleStore,
  ) {
    this.loadCatalog();
  }

  private loadCatalog(): void {
    const catalogPath = path.resolve(__dirname, '../../data/papers.json');
    if (!fs.existsSync(catalogPath)) {
      console.warn(`[PapersService] Warning: Catalog file not found at ${catalogPath}`);
      return;
    }

    try {
      const rawData = fs.readFileSync(catalogPath, 'utf-8');
      const papersList = JSON.parse(rawData) as StoredPaper[];
      for (const paper of papersList) {
        this.papers.set(paper.id, paper);
      }
      console.log(`[PapersService] Loaded ${this.papers.size} papers from catalog.`);
    } catch (err) {
      console.error('[PapersService] Error loading papers catalog:', err);
    }
  }

  private articles(): ArticleStore {
    return this.articleStoreOverride ?? getArticleStore();
  }

  /** Artículo de autor ya publicable (con PDF), visto como entrada del catálogo. */
  private findAuthorPaper(id: string): StoredPaper | undefined {
    const article = this.articles().getById(id);
    return article?.pdfUploadedAt ? fromArticle(article) : undefined;
  }

  private find(id: string): StoredPaper | undefined {
    return this.papers.get(id) ?? this.findAuthorPaper(id);
  }

  /** Primero los artículos de autores (los más recientes arriba), luego el catálogo del piloto. */
  public getAllPreviews(): PaperPreview[] {
    const fromAuthors = this.articles().listWithPdf().map(fromArticle);
    return [...fromAuthors, ...this.papers.values()].map((paper) => this.toPreview(paper));
  }

  public getPaperById(id: string): PaperFull | null {
    const paper = this.find(id);
    return paper ? this.toFull(paper) : null;
  }

  public getPaperPreviewById(id: string): PaperPreview | null {
    const paper = this.find(id);
    return paper ? this.toPreview(paper) : null;
  }

  /** Bytes del PDF de un artículo de autor; `undefined` si no es un artículo con PDF. */
  public getPaperPdf(id: string): ArticlePdf | undefined {
    if (this.papers.has(id)) return undefined;
    return this.articles().getPdf(id);
  }

  /**
   * Wallet que cobra el 98% del artículo. Sale del autor dueño (tabla `authors`);
   * si el artículo no tiene autor asignado, cae a la tesorería por defecto, de
   * modo que la respuesta siempre trae una dirección válida.
   */
  private resolvePublisherWallet(paper: StoredPaper): string {
    const fallback = config.stellarTreasuryPublicKey;
    if (!paper.authorId) return fallback;
    const authors = this.authorStoreOverride ?? getAuthorStore();
    return authors.get(paper.authorId)?.wallet ?? fallback;
  }

  private toPreview(paper: StoredPaper): PaperPreview {
    return {
      id: paper.id,
      title: paper.title,
      authors: paper.authors,
      abstract: paper.abstract,
      publishedDate: paper.publishedDate,
      publisher: paper.publisher,
      doi: paper.doi,
      priceUsdc: resolvePaperPriceUsdc(paper.priceUsdc),
      previewSnippet: paper.previewSnippet,
      discipline: paper.discipline,
      publisherWallet: this.resolvePublisherWallet(paper),
      contentFormat: paper.contentFormat ?? 'markdown',
    };
  }

  private toFull(paper: StoredPaper): PaperFull {
    // `authorId` es interno: no se expone. La respuesta trae solo `publisherWallet`.
    return {
      ...this.toPreview(paper),
      fullContentMarkdown: paper.fullContentMarkdown,
      pdfDownloadUrl: paper.pdfDownloadUrl,
      references: paper.references,
    };
  }
}

/** Un artículo subido por su autor, en la forma del catálogo. Sin Markdown: su contenido es el PDF. */
function fromArticle(article: ArticleRecord): StoredPaper {
  return {
    id: article.id,
    authorId: article.authorId,
    title: article.title,
    authors: article.authors,
    abstract: article.abstract,
    // Fecha de publicación en PaperPay: cuando el PDF quedó disponible.
    publishedDate: (article.pdfUploadedAt ?? article.createdAt).slice(0, 10),
    publisher: article.publisher,
    doi: article.doi,
    priceUsdc: article.priceUsdc,
    previewSnippet: article.previewSnippet,
    discipline: article.discipline,
    references: article.references,
    contentFormat: 'pdf',
    pdfDownloadUrl: paperPdfPath(article.id),
  };
}

export const papersService = new PapersService();
