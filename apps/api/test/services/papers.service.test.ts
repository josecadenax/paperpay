import { describe, it, expect } from 'vitest';
import type { PaperFull } from '@paperpay/shared';
import { config } from '../../src/config';
import { papersService, PapersService } from '../../src/services/papers.service';
import { AuthorStore } from '../../src/store/authors.store';
import { openDatabase } from '../../src/store/database';

describe('PapersService', () => {
  it('should load all papers in the catalog', () => {
    const previews = papersService.getAllPreviews();
    expect(previews.length).toBeGreaterThanOrEqual(3);

    const first = previews[0];
    expect(first.id).toBeDefined();
    expect(first.title).toBeDefined();
    expect(first.priceUsdc).toBe(0.50);
    expect(first.previewSnippet).toBeDefined();

    // Verify preview does NOT contain full content
    expect((first as unknown as { fullContentMarkdown?: string }).fullContentMarkdown).toBeUndefined();
  });

  it('should return full paper by valid ID', () => {
    const paper = papersService.getPaperById('autonomous-ai-micropayments');
    expect(paper).not.toBeNull();
    expect(paper?.id).toBe('autonomous-ai-micropayments');
    expect(paper?.fullContentMarkdown).toBeDefined();
    expect(paper?.fullContentMarkdown.length).toBeGreaterThan(100);
    expect(paper?.references).toBeInstanceOf(Array);
  });

  it('should return null for non-existent paper ID', () => {
    const paper = papersService.getPaperById('non-existent-paper-id-xyz');
    expect(paper).toBeNull();
  });

  it('should return preview by valid ID', () => {
    const preview = papersService.getPaperPreviewById('crispr-nanomedicine-biotech');
    expect(preview).not.toBeNull();
    expect(preview?.id).toBe('crispr-nanomedicine-biotech');
    expect((preview as unknown as { fullContentMarkdown?: string }).fullContentMarkdown).toBeUndefined();
  });

  it('should return null preview for non-existent paper ID', () => {
    const preview = papersService.getPaperPreviewById('non-existent-paper-id-xyz');
    expect(preview).toBeNull();
  });
});

const AUTHOR_WALLET = 'GAB2NXBPZMJEPZPXMAAEZDJA7SB6ZQRHTT2KF4Z7LMOEAJKSP4JBCWRV';

/** PapersService con un almacén de autores propio y un artículo inyectado a mano. */
function serviceWithPaper(paper: Partial<PaperFull> & { id: string }): {
  service: PapersService;
  authors: AuthorStore;
} {
  const authors = new AuthorStore(openDatabase(':memory:'));
  const service = new PapersService(authors);
  const store = (service as unknown as { papers: Map<string, unknown> }).papers;
  store.set(paper.id, paper);
  return { service, authors };
}

describe('PapersService · publisherWallet (E5)', () => {
  it("resolves the author's wallet when the paper has an author", () => {
    const { service, authors } = serviceWithPaper({ id: 'p1', priceUsdc: 0.5, authorId: 'etzel' });
    authors.upsert({ id: 'etzel', wallet: AUTHOR_WALLET, displayName: 'Etzel' });

    expect(service.getPaperPreviewById('p1')?.publisherWallet).toBe(AUTHOR_WALLET);
    expect(service.getPaperById('p1')?.publisherWallet).toBe(AUTHOR_WALLET);
  });

  it('falls back to the treasury when the author id is unknown', () => {
    const { service } = serviceWithPaper({ id: 'p2', priceUsdc: 0.5, authorId: 'ghost' });
    expect(service.getPaperPreviewById('p2')?.publisherWallet).toBe(config.stellarTreasuryPublicKey);
  });

  it('falls back to the treasury when the paper has no author', () => {
    const { service } = serviceWithPaper({ id: 'p3', priceUsdc: 0.5 });
    expect(service.getPaperPreviewById('p3')?.publisherWallet).toBe(config.stellarTreasuryPublicKey);
  });
});
