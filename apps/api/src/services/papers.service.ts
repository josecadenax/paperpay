import fs from 'fs';
import path from 'path';
import { PaperFull, PaperPreview, resolvePaperPriceUsdc } from '@paperpay/shared';
import { config } from '../config';
import { AuthorStore, getAuthorStore } from '../store/authors.store';

/**
 * Artículo tal como vive en el catálogo: todo menos la wallet (que se resuelve),
 * más `authorId`, que es interno y no sale en la respuesta: solo sirve para resolver
 * la wallet de cobro desde la tabla `authors`.
 */
type StoredPaper = Omit<PaperFull, 'publisherWallet'> & { authorId?: string };

export class PapersService {
  private papers: Map<string, StoredPaper> = new Map();

  constructor(private readonly authorStoreOverride?: AuthorStore) {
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

  public getAllPreviews(): PaperPreview[] {
    return Array.from(this.papers.values()).map((paper) => this.toPreview(paper));
  }

  public getPaperById(id: string): PaperFull | null {
    const paper = this.papers.get(id);
    return paper ? this.toFull(paper) : null;
  }

  public getPaperPreviewById(id: string): PaperPreview | null {
    const paper = this.papers.get(id);
    return paper ? this.toPreview(paper) : null;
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

export const papersService = new PapersService();
