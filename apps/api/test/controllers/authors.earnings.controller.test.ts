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
import { getPaymentStore } from '../../src/store/payments.store';

const mockedTrustline = vi.mocked(hasUsdcTrustline);

/** Login completo de un autor: reto, firma, sesión. Devuelve el token. */
async function authorToken(wallet: Keypair): Promise<string> {
  const challenge = await request(app).post('/api/authors/challenge').send({ wallet: wallet.publicKey() });
  const tx = TransactionBuilder.fromXDR(challenge.body.transaction, Networks.TESTNET);
  tx.sign(wallet);
  const session = await request(app).post('/api/authors/session').send({ transaction: tx.toXDR() });
  expect(session.status).toBe(200);
  return session.body.token as string;
}

/** Publica un artículo y devuelve su id. */
async function createArticle(token: string, title: string, priceUsdc: number): Promise<string> {
  const res = await request(app)
    .post('/api/authors/articles')
    .set('authorization', `Bearer ${token}`)
    .send({
      title,
      authors: ['Etzel Garrido'],
      abstract: 'Un resumen breve.',
      publisher: 'Open Journal de Prueba',
      previewSnippet: 'Primeras líneas…',
      references: [],
      priceUsdc,
    });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

let hashCounter = 0;
/** Guarda un pago como lo deja la API al liquidar. Devuelve su hash. */
function pay(paperId: string, amountStroops: string, publisherStroops?: string): string {
  hashCounter += 1;
  const txHash = `ea${hashCounter.toString(16).padStart(62, '0')}`;
  getPaymentStore().save({
    txHash,
    paperId,
    payer: Keypair.random().publicKey(),
    amountStroops,
    method: publisherStroops ? 'x402' : 'pollar',
    publisherStroops,
  });
  return txHash;
}

function earnings(token: string) {
  return request(app).get('/api/authors/earnings').set('authorization', `Bearer ${token}`);
}

describe('Authors Controller · ganancias (#92)', () => {
  beforeEach(() => {
    mockedTrustline.mockReset();
    mockedTrustline.mockResolvedValue(true);
  });

  it('asks for an author session', async () => {
    const none = await request(app).get('/api/authors/earnings');
    expect(none.status).toBe(401);

    // Un token de lectura no sirve como sesión de autor.
    const reader = jwtService.issueAccessToken({ sub: Keypair.random().publicKey(), paperId: 'p', txHash: 'a'.repeat(64) });
    const wrong = await earnings(reader);
    expect(wrong.status).toBe(401);
  });

  it('returns zeros for a wallet that has not published', async () => {
    const res = await earnings(await authorToken(Keypair.random()));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ totals: { sales: 0, grossStroops: '0', netStroops: '0' }, byArticle: [], recent: [] });
  });

  it('lists an article without sales with zeros', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token, 'Sin ventas', 0.5);

    const res = await earnings(token);
    expect(res.body.totals).toEqual({ sales: 0, grossStroops: '0', netStroops: '0' });
    expect(res.body.byArticle).toEqual([
      { articleId: id, title: 'Sin ventas', sales: 0, grossStroops: '0', netStroops: '0' },
    ]);
  });

  it('counts only payments linked to the articles of the author in session', async () => {
    const token = await authorToken(Keypair.random());
    const other = await authorToken(Keypair.random());
    const first = await createArticle(token, 'Primero', 0.75);
    const second = await createArticle(token, 'Segundo', 0.5);
    const foreign = await createArticle(other, 'Ajeno', 0.5);

    pay(first, '7500000', '7350000');
    pay(first, '7500000', '7350000');
    pay(second, '5000000'); // llegó entero a la tesorería: venta sin neto
    pay(foreign, '5000000', '4900000');
    pay('autonomous-ai-micropayments', '5000000', '4900000'); // catálogo del piloto
    const last = pay(second, '5000000', '4900000');

    const res = await earnings(token);
    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({ sales: 4, grossStroops: '25000000', netStroops: '19600000' });
    // Mismo orden que el panel: el artículo más reciente primero.
    expect(res.body.byArticle).toEqual([
      { articleId: second, title: 'Segundo', sales: 2, grossStroops: '10000000', netStroops: '4900000' },
      { articleId: first, title: 'Primero', sales: 2, grossStroops: '15000000', netStroops: '14700000' },
    ]);
    expect(res.body.recent).toHaveLength(4);
    expect(res.body.recent[0]).toMatchObject({
      articleId: second, title: 'Segundo', amountStroops: '5000000', netStroops: '4900000', txHash: last,
    });
    expect(res.body.recent[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // Nada que identifique al lector sale en la respuesta.
    expect(JSON.stringify(res.body)).not.toMatch(/payer/);

    const theirs = await earnings(other);
    expect(theirs.body.totals).toEqual({ sales: 1, grossStroops: '5000000', netStroops: '4900000' });
  });

  it('drops the sales of an article after its author deletes it', async () => {
    const token = await authorToken(Keypair.random());
    const id = await createArticle(token, 'Por borrar', 0.5);
    pay(id, '5000000', '4900000');
    expect((await earnings(token)).body.totals.sales).toBe(1);

    const removed = await request(app).delete(`/api/authors/articles/${id}`).set('authorization', `Bearer ${token}`);
    expect(removed.status).toBeLessThan(300);

    const res = await earnings(token);
    expect(res.body).toEqual({ totals: { sales: 0, grossStroops: '0', netStroops: '0' }, byArticle: [], recent: [] });
  });
});
