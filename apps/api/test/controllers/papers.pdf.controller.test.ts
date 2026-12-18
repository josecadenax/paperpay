import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Keypair } from '@stellar/stellar-sdk';
import type { PaperPreview, X402PaymentRequiredHeader } from '@paperpay/shared';
import app from '../../src/app';
import { config } from '../../src/config';
import { jwtService } from '../../src/services/jwt.service';
import { getArticleStore } from '../../src/store/articles.store';
import { getAuthorStore } from '../../src/store/authors.store';
import { decodeBase64Json } from '../../src/utils/base64';

const PDF = Buffer.from('%PDF-1.7\nartículo de prueba\n%%EOF');
const CONTRACT = 'CDE74TBPPVOQLAU4KQBRPS7QFHU3LG7XFX3T345EHYVDXZXPK5JGENIN';
const MARKDOWN_PAPER = 'autonomous-ai-micropayments';

/** Autor con wallet propia y un artículo suyo; con `withPdf`, ya publicable. */
function authorArticle(withPdf: boolean): { id: string; wallet: string } {
  const wallet = Keypair.random().publicKey();
  const authorId = `autor-${wallet.slice(0, 8)}`;
  getAuthorStore().upsert({ id: authorId, wallet, displayName: 'Autora de prueba' });
  const article = getArticleStore().create({
    authorId,
    title: 'Micropagos en ciencia abierta',
    authors: ['Etzel Garrido'],
    abstract: 'Un resumen breve.',
    publisher: 'Open Journal de Prueba',
    previewSnippet: 'Primeras líneas…',
    references: ['Ref 1'],
    priceUsdc: 0.75,
  });
  if (withPdf) getArticleStore().attachPdf(article.id, PDF, 'micropagos.pdf');
  return { id: article.id, wallet };
}

function readerToken(paperId: string): string {
  return jwtService.issueAccessToken({ sub: Keypair.random().publicKey(), paperId, txHash: 'a'.repeat(64) });
}

describe('Catálogo con artículos de autor y PDF tras el pago', () => {
  const originalContract = config.splitterContractId;
  afterEach(() => {
    config.splitterContractId = originalContract;
  });

  it('lists an author article once it has its PDF, first, as pdf, paying the author', async () => {
    const { id, wallet } = authorArticle(true);
    const res = await request(app).get('/api/papers');
    expect(res.status).toBe(200);
    const first = res.body[0] as PaperPreview & { fullContentMarkdown?: string };
    expect(first.id).toBe(id);
    expect(first.contentFormat).toBe('pdf');
    expect(first.publisherWallet).toBe(wallet);
    expect(first.priceUsdc).toBe(0.75);
    expect(first.publishedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(first.fullContentMarkdown).toBeUndefined();

    const pilot = (res.body as PaperPreview[]).find((p) => p.id === MARKDOWN_PAPER);
    expect(pilot?.contentFormat).toBe('markdown');
  });

  it('keeps an article without PDF out of the catalog', async () => {
    const { id } = authorArticle(false);
    const list = await request(app).get('/api/papers');
    expect((list.body as PaperPreview[]).some((p) => p.id === id)).toBe(false);
    const one = await request(app).get(`/api/papers/${id}`);
    expect(one.status).toBe(404);
  });

  it('charges an author article through the contract with the author as publisher', async () => {
    config.splitterContractId = CONTRACT;
    const { id, wallet } = authorArticle(true);
    const res = await request(app).get(`/api/papers/${id}`);
    expect(res.status).toBe(402);
    const header = decodeBase64Json<X402PaymentRequiredHeader>(res.headers['payment-required']);
    expect(header.accepts[0].amount).toBe('7500000');
    expect(header.accepts[0].extra?.splitter).toEqual({ contractId: CONTRACT, publisher: wallet });
    expect(res.body.preview.contentFormat).toBe('pdf');
  });

  it('returns the paper with its PDF route (and no markdown) to a paid reader', async () => {
    const { id } = authorArticle(true);
    const res = await request(app).get(`/api/papers/${id}`).set('authorization', `Bearer ${readerToken(id)}`);
    expect(res.status).toBe(200);
    expect(res.body.paper.pdfDownloadUrl).toBe(`/api/papers/${id}/pdf`);
    expect(res.body.paper.fullContentMarkdown).toBeUndefined();
    expect(res.body.paper.references).toEqual(['Ref 1']);
  });

  it('serves the PDF bytes only with the access token of that paper', async () => {
    const { id } = authorArticle(true);
    const res = await request(app)
      .get(`/api/papers/${id}/pdf`)
      .set('authorization', `Bearer ${readerToken(id)}`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe('inline; filename="micropagos.pdf"');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(res.body as Buffer, PDF)).toBe(0);
  });

  it('refuses the PDF without a token, with another paper token or with an author token', async () => {
    const { id, wallet } = authorArticle(true);
    const other = authorArticle(true);

    const none = await request(app).get(`/api/papers/${id}/pdf`);
    expect(none.status).toBe(401);
    expect(none.body.error).toBe('ACCESS_REQUIRED');

    const otherToken = await request(app)
      .get(`/api/papers/${id}/pdf`)
      .set('authorization', `Bearer ${readerToken(other.id)}`);
    expect(otherToken.status).toBe(401);

    const author = await request(app)
      .get(`/api/papers/${id}/pdf`)
      .set('authorization', `Bearer ${jwtService.issueAuthorToken({ sub: wallet })}`);
    expect(author.status).toBe(401);

    const garbage = await request(app).get(`/api/papers/${id}/pdf`).set('authorization', 'Bearer nope');
    expect(garbage.status).toBe(401);
  });

  it('answers 404 for the PDF of a markdown paper, an unknown id or an article without PDF', async () => {
    const pending = authorArticle(false);
    for (const id of [MARKDOWN_PAPER, 'no-existe', pending.id]) {
      const res = await request(app).get(`/api/papers/${id}/pdf`).set('authorization', `Bearer ${readerToken(id)}`);
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('PDF_NOT_FOUND');
    }
  });
});
