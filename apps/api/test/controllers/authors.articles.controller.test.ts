import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';

// La comprobación de trustline va a Horizon: se simula para no pegarle a la red.
vi.mock('../../src/services/stellar-account.service', () => ({
  hasUsdcTrustline: vi.fn(),
}));

import app from '../../src/app';
import { hasUsdcTrustline } from '../../src/services/stellar-account.service';
import { jwtService } from '../../src/services/jwt.service';

const mockedTrustline = vi.mocked(hasUsdcTrustline);
const PDF = Buffer.from('%PDF-1.7\nfake pdf bytes\n%%EOF');

/** Login completo de un autor: reto, firma, sesión. Devuelve el token. */
async function authorToken(wallet: Keypair): Promise<string> {
  const challenge = await request(app).post('/api/authors/challenge').send({ wallet: wallet.publicKey() });
  const tx = TransactionBuilder.fromXDR(challenge.body.transaction, Networks.TESTNET);
  tx.sign(wallet);
  const session = await request(app).post('/api/authors/session').send({ transaction: tx.toXDR() });
  expect(session.status).toBe(200);
  return session.body.token as string;
}

function articleBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'Micropagos en ciencia abierta',
    authors: ['Etzel Garrido'],
    abstract: 'Un resumen breve.',
    publisher: 'Open Journal de Prueba',
    previewSnippet: 'Primeras líneas…',
    references: ['Ref 1'],
    ...over,
  };
}

/** Publica un artículo y devuelve su id. */
async function createArticle(token: string, over: Record<string, unknown> = {}): Promise<string> {
  const res = await request(app)
    .post('/api/authors/articles')
    .set('authorization', `Bearer ${token}`)
    .send(articleBody(over));
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe('Authors Controller · artículos (E1/E4)', () => {
  beforeEach(() => {
    mockedTrustline.mockReset();
    mockedTrustline.mockResolvedValue(true);
  });

  it('publishes metadata (PDF pending) and lists it back', async () => {
    const token = await authorToken(Keypair.random());

    const created = await request(app)
      .post('/api/authors/articles')
      .set('authorization', `Bearer ${token}`)
      .send(articleBody({ priceUsdc: 0.75 }));
    expect(created.status).toBe(201);
    expect(created.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.body.priceUsdc).toBe(0.75);
    expect(created.body.hasPdf).toBe(false);

    const mine = await request(app).get('/api/authors/articles').set('authorization', `Bearer ${token}`);
    expect(mine.status).toBe(200);
    expect(mine.body.articles).toHaveLength(1);
    expect(mine.body.articles[0].id).toBe(created.body.id);
    expect(mine.body.articles[0].hasPdf).toBe(false);
  });

  it('creates the author identity on first publish, tied to the login wallet', async () => {
    const wallet = Keypair.random();
    const token = await authorToken(wallet);
    await createArticle(token, { publisher: 'Revista Etzel', authorDisplayName: 'Etzel Garrido' });

    const challenge = await request(app).post('/api/authors/challenge').send({ wallet: wallet.publicKey() });
    const tx = TransactionBuilder.fromXDR(challenge.body.transaction, Networks.TESTNET);
    tx.sign(wallet);
    const session = await request(app).post('/api/authors/session').send({ transaction: tx.toXDR() });
    expect(session.body.authorId).toBeDefined();
    expect(session.body.displayName).toBe('Etzel Garrido');
  });

  it('clamps an out-of-range price and defaults a missing one', async () => {
    const token = await authorToken(Keypair.random());
    const high = await request(app)
      .post('/api/authors/articles')
      .set('authorization', `Bearer ${token}`)
      .send(articleBody({ priceUsdc: 99 }));
    expect(high.body.priceUsdc).toBe(2);

    const none = await request(app)
      .post('/api/authors/articles')
      .set('authorization', `Bearer ${token}`)
      .send(articleBody());
    expect(none.body.priceUsdc).toBe(0.5);
  });

  it('rejects a publish with a missing title', async () => {
    const token = await authorToken(Keypair.random());
    const res = await request(app)
      .post('/api/authors/articles')
      .set('authorization', `Bearer ${token}`)
      .send(articleBody({ title: '' }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_BODY');
  });

  it('uploads the PDF for an own article and flips hasPdf', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token);

    const up = await request(app)
      .put(`/api/authors/articles/${id}/pdf?filename=paper.pdf`)
      .set('authorization', `Bearer ${token}`)
      .set('content-type', 'application/pdf')
      .send(PDF);
    expect(up.status).toBe(200);
    expect(up.body.hasPdf).toBe(true);
    expect(up.body.pdfFilename).toBe('paper.pdf');

    const mine = await request(app).get('/api/authors/articles').set('authorization', `Bearer ${token}`);
    expect(mine.body.articles[0].hasPdf).toBe(true);
  });

  it('rejects a body that is not a PDF', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token);
    const res = await request(app)
      .put(`/api/authors/articles/${id}/pdf`)
      .set('authorization', `Bearer ${token}`)
      .set('content-type', 'application/pdf')
      .send(Buffer.from('not a pdf'));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('NOT_A_PDF');
  });

  it('refuses to upload a PDF to someone else article', async () => {
    const owner = await authorToken(Keypair.random());
    const id = await createArticle(owner);

    const intruder = await authorToken(Keypair.random());
    const res = await request(app)
      .put(`/api/authors/articles/${id}/pdf`)
      .set('authorization', `Bearer ${intruder}`)
      .set('content-type', 'application/pdf')
      .send(PDF);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_OWNER');
  });

  it('returns 404 uploading a PDF to a missing article', async () => {
    const token = await authorToken(Keypair.random());
    const res = await request(app)
      .put('/api/authors/articles/does-not-exist/pdf')
      .set('authorization', `Bearer ${token}`)
      .set('content-type', 'application/pdf')
      .send(PDF);
    expect(res.status).toBe(404);
  });

  it('refuses author routes without a token or with a reader token', async () => {
    const noAuth = await request(app).post('/api/authors/articles').send(articleBody());
    expect(noAuth.status).toBe(401);
    expect(noAuth.body.error).toBe('NO_AUTH');

    const readerToken = jwtService.issueAccessToken({ sub: 'GREADER', paperId: 'p1', txHash: 'h1' });
    const reader = await request(app)
      .post('/api/authors/articles')
      .set('authorization', `Bearer ${readerToken}`)
      .send(articleBody());
    expect(reader.status).toBe(401);
    expect(reader.body.error).toBe('INVALID_AUTH');
  });

  it('returns an empty list for an author who has not published', async () => {
    const token = await authorToken(Keypair.random());
    const res = await request(app).get('/api/authors/articles').set('authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.articles).toEqual([]);
  });

  it('rejects a PDF over the size limit with JSON, not HTML', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token);
    const tooBig = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(16 * 1024 * 1024)]);
    const res = await request(app)
      .put(`/api/authors/articles/${id}/pdf`)
      .set('authorization', `Bearer ${token}`)
      .set('content-type', 'application/pdf')
      .send(tooBig);
    expect(res.status).toBe(413);
    expect(res.type).toBe('application/json');
    expect(res.body.error).toBe('PDF_TOO_LARGE');
  });

  it('rejects oversized metadata without the PDF message', async () => {
    const token = await authorToken(Keypair.random());
    const res = await request(app)
      .post('/api/authors/articles')
      .set('authorization', `Bearer ${token}`)
      .send(articleBody({ abstract: 'a'.repeat(200 * 1024) }));
    expect(res.status).toBe(413);
    expect(res.type).toBe('application/json');
    expect(res.body.error).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects a broken JSON body with JSON, not HTML', async () => {
    const token = await authorToken(Keypair.random());
    const res = await request(app)
      .post('/api/authors/articles')
      .set('authorization', `Bearer ${token}`)
      .set('content-type', 'application/json')
      .send('{"title": not valid json');
    expect(res.status).toBe(400);
    expect(res.type).toBe('application/json');
    expect(res.body.error).toBe('INVALID_JSON');
  });

  it('edits metadata, clamps the price and leaves untouched fields alone', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token, { discipline: 'Biología', priceUsdc: 0.75 });

    const res = await request(app)
      .patch(`/api/authors/articles/${id}`)
      .set('authorization', `Bearer ${token}`)
      .send({ title: 'Título nuevo', priceUsdc: 99 });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Título nuevo');
    expect(res.body.priceUsdc).toBe(2); // acotado al máximo
    expect(res.body.publisher).toBe('Open Journal de Prueba'); // sin tocar
    expect(res.body.discipline).toBe('Biología'); // sin tocar
  });

  it('clears discipline and doi when sent empty', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token, { discipline: 'Física', doi: '10.1/x' });

    const res = await request(app)
      .patch(`/api/authors/articles/${id}`)
      .set('authorization', `Bearer ${token}`)
      .send({ discipline: '', doi: '' });
    expect(res.status).toBe(200);
    expect(res.body.discipline).toBeUndefined();
    expect(res.body.doi).toBeUndefined();
  });

  it('rejects an edit that empties a required field', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token);
    const res = await request(app)
      .patch(`/api/authors/articles/${id}`)
      .set('authorization', `Bearer ${token}`)
      .send({ title: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_BODY');
  });

  it('refuses to edit or delete someone else article', async () => {
    const owner = await authorToken(Keypair.random());
    const id = await createArticle(owner);
    const intruder = await authorToken(Keypair.random());

    const edit = await request(app)
      .patch(`/api/authors/articles/${id}`)
      .set('authorization', `Bearer ${intruder}`)
      .send({ title: 'Secuestrado' });
    expect(edit.status).toBe(403);
    expect(edit.body.error).toBe('NOT_OWNER');

    const del = await request(app).delete(`/api/authors/articles/${id}`).set('authorization', `Bearer ${intruder}`);
    expect(del.status).toBe(403);
    expect(del.body.error).toBe('NOT_OWNER');
  });

  it('returns 404 editing or deleting a missing article', async () => {
    const token = await authorToken(Keypair.random());
    const edit = await request(app)
      .patch('/api/authors/articles/does-not-exist')
      .set('authorization', `Bearer ${token}`)
      .send({ title: 'x' });
    expect(edit.status).toBe(404);

    const del = await request(app)
      .delete('/api/authors/articles/does-not-exist')
      .set('authorization', `Bearer ${token}`);
    expect(del.status).toBe(404);
  });

  it('deletes an own article and drops it from the list', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token);

    const del = await request(app).delete(`/api/authors/articles/${id}`).set('authorization', `Bearer ${token}`);
    expect(del.status).toBe(204);

    const mine = await request(app).get('/api/authors/articles').set('authorization', `Bearer ${token}`);
    expect(mine.body.articles.find((a: { id: string }) => a.id === id)).toBeUndefined();
  });
});
