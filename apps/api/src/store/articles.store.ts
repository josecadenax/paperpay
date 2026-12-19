import { randomUUID } from 'node:crypto';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { getDatabase } from './database';

/**
 * Artículo subido por un autor (E1/E4). Los metadatos van en JSON; el contenido
 * es un PDF que se sube aparte y se guarda como BLOB (no viaja en este registro).
 * Su wallet de cobro sale del autor, no de aquí.
 */
export interface ArticleRecord {
  id: string;
  /** Autor dueño; su wallet recibe el 98% (tabla `authors`). */
  authorId: string;
  title: string;
  /** Autores que firman el artículo (nombres visibles). */
  authors: string[];
  abstract: string;
  publisher: string;
  discipline?: string;
  doi?: string;
  previewSnippet: string;
  references: string[];
  /** Precio en USDC ya acotado al rango permitido por quien llama. */
  priceUsdc: number;
  /** Nombre del PDF subido, si ya se subió. */
  pdfFilename?: string;
  /** Tamaño del PDF en bytes, si ya se subió. */
  pdfSize?: number;
  /** Cuándo se subió el PDF (ISO 8601); ausente mientras no hay PDF. */
  pdfUploadedAt?: string;
  createdAt: string;
}

/** Metadatos para dar de alta un artículo; el id, la fecha y el PDF los pone el almacén. */
export type ArticleInput = Omit<
  ArticleRecord,
  'id' | 'createdAt' | 'pdfFilename' | 'pdfSize' | 'pdfUploadedAt'
>;

/**
 * Metadatos editables de un artículo: todos opcionales. Un campo ausente no se
 * toca; `discipline`/`doi` con la clave presente y valor `undefined` se borran.
 * El autor dueño, la fecha de alta y el PDF no se editan por aquí.
 */
export type ArticleUpdate = Partial<Omit<ArticleInput, 'authorId'>>;

/** Contenido del PDF de un artículo. */
export interface ArticlePdf {
  bytes: Uint8Array;
  filename: string;
}

interface ArticleRow {
  id: string;
  author_id: string;
  title: string;
  authors_json: string;
  abstract: string;
  publisher: string;
  discipline: string | null;
  doi: string | null;
  preview_snippet: string;
  references_json: string;
  price_usdc: number;
  pdf_filename: string | null;
  pdf_size: number | null;
  pdf_uploaded_at: string | null;
  created_at: string;
}

interface PdfRow {
  pdf_bytes: Uint8Array | null;
  pdf_filename: string | null;
}

// El BLOB del PDF no se trae en las lecturas de metadatos: se pide aparte.
const META_COLUMNS =
  'id, author_id, title, authors_json, abstract, publisher, discipline, doi, preview_snippet, references_json, price_usdc, pdf_filename, pdf_size, pdf_uploaded_at, created_at';

/** Registro durable de artículos de autores. */
export class ArticleStore {
  private readonly insertStmt: StatementSync;
  private readonly selectById: StatementSync;
  private readonly selectByAuthor: StatementSync;
  private readonly selectWithPdf: StatementSync;
  private readonly attachPdfStmt: StatementSync;
  private readonly selectPdf: StatementSync;
  private readonly updateMetaStmt: StatementSync;
  private readonly deleteStmt: StatementSync;

  public constructor(db: DatabaseSync) {
    this.insertStmt = db.prepare(
      `INSERT INTO articles
         (id, author_id, title, authors_json, abstract, publisher, discipline, doi,
          preview_snippet, references_json, price_usdc, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    this.selectById = db.prepare(`SELECT ${META_COLUMNS} FROM articles WHERE id = ?`);
    // rowid desempata cuando dos altas caen en el mismo milisegundo: el último entra primero.
    this.selectByAuthor = db.prepare(
      `SELECT ${META_COLUMNS} FROM articles WHERE author_id = ? ORDER BY created_at DESC, rowid DESC`,
    );
    // Catálogo público: solo los artículos que ya tienen su PDF, el más reciente primero.
    this.selectWithPdf = db.prepare(
      `SELECT ${META_COLUMNS} FROM articles WHERE pdf_uploaded_at IS NOT NULL ORDER BY pdf_uploaded_at DESC, rowid DESC`,
    );
    this.attachPdfStmt = db.prepare(
      `UPDATE articles SET pdf_bytes = ?, pdf_filename = ?, pdf_size = ?, pdf_uploaded_at = ? WHERE id = ?`,
    );
    this.selectPdf = db.prepare('SELECT pdf_bytes, pdf_filename FROM articles WHERE id = ?');
    // Solo metadatos: el PDF, el autor dueño y la fecha de alta no se tocan aquí.
    this.updateMetaStmt = db.prepare(
      `UPDATE articles SET title = ?, authors_json = ?, abstract = ?, publisher = ?, discipline = ?,
         doi = ?, preview_snippet = ?, references_json = ?, price_usdc = ? WHERE id = ?`,
    );
    this.deleteStmt = db.prepare('DELETE FROM articles WHERE id = ?');
  }

  /** Da de alta los metadatos de un artículo (sin PDF todavía) y devuelve el registro. */
  public create(input: ArticleInput): ArticleRecord {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.insertStmt.run(
      id,
      input.authorId,
      input.title,
      JSON.stringify(input.authors),
      input.abstract,
      input.publisher,
      input.discipline ?? null,
      input.doi ?? null,
      input.previewSnippet,
      JSON.stringify(input.references),
      input.priceUsdc,
      createdAt,
    );
    return { ...input, id, createdAt };
  }

  public getById(id: string): ArticleRecord | undefined {
    const row = this.selectById.get(id) as ArticleRow | undefined;
    return row ? toRecord(row) : undefined;
  }

  /** Artículos de un autor, del más reciente al más antiguo. */
  public listByAuthor(authorId: string): ArticleRecord[] {
    return (this.selectByAuthor.all(authorId) as unknown as ArticleRow[]).map(toRecord);
  }

  /** Artículos que ya tienen PDF (los que entran al catálogo público), el más reciente primero. */
  public listWithPdf(): ArticleRecord[] {
    return (this.selectWithPdf.all() as unknown as ArticleRow[]).map(toRecord);
  }

  /** Guarda (o reemplaza) el PDF de un artículo y devuelve el registro actualizado. */
  public attachPdf(id: string, bytes: Uint8Array, filename: string): ArticleRecord | undefined {
    this.attachPdfStmt.run(bytes, filename, bytes.byteLength, new Date().toISOString(), id);
    return this.getById(id);
  }

  /**
   * Actualiza los metadatos de un artículo y devuelve el registro. Un campo ausente
   * en `patch` se mantiene; `discipline`/`doi` con la clave presente y valor vacío
   * se borran. Devuelve `undefined` si el artículo no existe.
   */
  public update(id: string, patch: ArticleUpdate): ArticleRecord | undefined {
    const current = this.getById(id);
    if (!current) return undefined;
    const next = {
      title: patch.title ?? current.title,
      authors: patch.authors ?? current.authors,
      abstract: patch.abstract ?? current.abstract,
      publisher: patch.publisher ?? current.publisher,
      discipline: 'discipline' in patch ? patch.discipline : current.discipline,
      doi: 'doi' in patch ? patch.doi : current.doi,
      previewSnippet: patch.previewSnippet ?? current.previewSnippet,
      references: patch.references ?? current.references,
      priceUsdc: patch.priceUsdc ?? current.priceUsdc,
    };
    this.updateMetaStmt.run(
      next.title,
      JSON.stringify(next.authors),
      next.abstract,
      next.publisher,
      next.discipline ?? null,
      next.doi ?? null,
      next.previewSnippet,
      JSON.stringify(next.references),
      next.priceUsdc,
      id,
    );
    return this.getById(id);
  }

  /** Borra un artículo (con su PDF). Devuelve `true` si existía. */
  public delete(id: string): boolean {
    return Number(this.deleteStmt.run(id).changes) > 0;
  }

  /** Bytes del PDF de un artículo, si ya se subió. */
  public getPdf(id: string): ArticlePdf | undefined {
    const row = this.selectPdf.get(id) as PdfRow | undefined;
    if (!row?.pdf_bytes) return undefined;
    return { bytes: row.pdf_bytes, filename: row.pdf_filename ?? `${id}.pdf` };
  }
}

function toRecord(row: ArticleRow): ArticleRecord {
  return {
    id: row.id,
    authorId: row.author_id,
    title: row.title,
    authors: JSON.parse(row.authors_json) as string[],
    abstract: row.abstract,
    publisher: row.publisher,
    discipline: row.discipline ?? undefined,
    doi: row.doi ?? undefined,
    previewSnippet: row.preview_snippet,
    references: JSON.parse(row.references_json) as string[],
    priceUsdc: row.price_usdc,
    pdfFilename: row.pdf_filename ?? undefined,
    pdfSize: row.pdf_size ?? undefined,
    pdfUploadedAt: row.pdf_uploaded_at ?? undefined,
    createdAt: row.created_at,
  };
}

let shared: ArticleStore | undefined;

/** Almacén de artículos del proceso, sobre la base compartida. */
export function getArticleStore(): ArticleStore {
  shared ??= new ArticleStore(getDatabase());
  return shared;
}
