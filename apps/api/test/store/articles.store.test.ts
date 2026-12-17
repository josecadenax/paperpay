import { describe, expect, it } from 'vitest';
import { AuthorStore } from '../../src/store/authors.store';
import { ArticleStore, ArticleInput } from '../../src/store/articles.store';
import { openDatabase } from '../../src/store/database';

const WALLET = 'GAB2NXBPZMJEPZPXMAAEZDJA7SB6ZQRHTT2KF4Z7LMOEAJKSP4JBCWRV';
const PDF = Buffer.from('%PDF-1.7\nfake pdf bytes\n%%EOF');

function newStores(): { authors: AuthorStore; articles: ArticleStore } {
  const db = openDatabase(':memory:');
  return { authors: new AuthorStore(db), articles: new ArticleStore(db) };
}

function sampleInput(authorId: string, over: Partial<ArticleInput> = {}): ArticleInput {
  return {
    authorId,
    title: 'Micropagos en ciencia abierta',
    authors: ['Etzel Garrido', 'Daniela Abundis'],
    abstract: 'Un resumen breve.',
    publisher: 'Open Journal de Prueba',
    discipline: 'Biología',
    doi: '10.1234/demo',
    previewSnippet: 'Primeras líneas…',
    references: ['Ref 1', 'Ref 2'],
    priceUsdc: 0.75,
    ...over,
  };
}

describe('ArticleStore', () => {
  it('saves metadata and reads it back with lists and optionals parsed, PDF pending', () => {
    const { authors, articles } = newStores();
    authors.upsert({ id: 'a1', wallet: WALLET, displayName: 'Etzel' });

    const saved = articles.create(sampleInput('a1'));
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(saved.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const got = articles.getById(saved.id);
    expect(got?.authors).toEqual(['Etzel Garrido', 'Daniela Abundis']);
    expect(got?.references).toEqual(['Ref 1', 'Ref 2']);
    expect(got?.priceUsdc).toBe(0.75);
    expect(got?.discipline).toBe('Biología');
    // Sin PDF al dar de alta.
    expect(got?.pdfUploadedAt).toBeUndefined();
    expect(articles.getPdf(saved.id)).toBeUndefined();
  });

  it('keeps absent optional fields as undefined', () => {
    const { authors, articles } = newStores();
    authors.upsert({ id: 'a1', wallet: WALLET, displayName: 'Etzel' });

    const saved = articles.create(sampleInput('a1', { discipline: undefined, doi: undefined, references: [] }));
    const got = articles.getById(saved.id);
    expect(got?.discipline).toBeUndefined();
    expect(got?.doi).toBeUndefined();
    expect(got?.references).toEqual([]);
  });

  it('attaches a PDF and reads the bytes back', () => {
    const { authors, articles } = newStores();
    authors.upsert({ id: 'a1', wallet: WALLET, displayName: 'Etzel' });
    const saved = articles.create(sampleInput('a1'));

    const updated = articles.attachPdf(saved.id, PDF, 'paper.pdf');
    expect(updated?.pdfFilename).toBe('paper.pdf');
    expect(updated?.pdfSize).toBe(PDF.byteLength);
    expect(updated?.pdfUploadedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const pdf = articles.getPdf(saved.id);
    expect(pdf?.filename).toBe('paper.pdf');
    expect(Buffer.from(pdf!.bytes).equals(PDF)).toBe(true);
    // El BLOB no viaja en los metadatos.
    expect('pdfBytes' in (articles.getById(saved.id) as object)).toBe(false);
  });

  it('lists an author articles newest first and ignores other authors', () => {
    const { authors, articles } = newStores();
    authors.upsert({ id: 'a1', wallet: WALLET, displayName: 'A1' });
    authors.upsert({ id: 'a2', wallet: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5', displayName: 'A2' });

    const first = articles.create(sampleInput('a1', { title: 'Primero' }));
    const second = articles.create(sampleInput('a1', { title: 'Segundo' }));
    articles.create(sampleInput('a2', { title: 'De otro autor' }));

    const mine = articles.listByAuthor('a1');
    expect(mine.map((a) => a.id)).toEqual([second.id, first.id]);
  });

  it('returns an empty list for an author with no articles', () => {
    const { authors, articles } = newStores();
    authors.upsert({ id: 'a1', wallet: WALLET, displayName: 'A1' });
    expect(articles.listByAuthor('a1')).toEqual([]);
  });

  it('rejects an article whose author does not exist (foreign key)', () => {
    const { articles } = newStores();
    expect(() => articles.create(sampleInput('ghost'))).toThrow();
  });
});
