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
import { getAuthorStore } from '../../src/store/authors.store';

const mockedTrustline = vi.mocked(hasUsdcTrustline);

// Pide un reto, lo firma con la wallet y devuelve el XDR firmado.
async function challengeAndSign(wallet: Keypair): Promise<string> {
  const res = await request(app).post('/api/authors/challenge').send({ wallet: wallet.publicKey() });
  expect(res.status).toBe(200);
  const tx = TransactionBuilder.fromXDR(res.body.transaction, Networks.TESTNET);
  tx.sign(wallet);
  return tx.toXDR();
}

describe('Authors Controller · SEP-10 (E5)', () => {
  beforeEach(() => {
    mockedTrustline.mockReset();
    mockedTrustline.mockResolvedValue(true);
  });

  it('returns a challenge transaction for a valid wallet', async () => {
    const res = await request(app)
      .post('/api/authors/challenge')
      .send({ wallet: Keypair.random().publicKey() });
    expect(res.status).toBe(200);
    expect(typeof res.body.transaction).toBe('string');
    expect(res.body.networkPassphrase).toBe(Networks.TESTNET);
  });

  it('rejects a challenge request without a wallet', async () => {
    const res = await request(app).post('/api/authors/challenge').send({});
    expect(res.status).toBe(400);
  });

  it('rejects a challenge request for an invalid wallet', async () => {
    const res = await request(app).post('/api/authors/challenge').send({ wallet: 'not-a-key' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_WALLET');
  });

  it('opens an author session when the signed challenge and trustline check pass', async () => {
    const wallet = Keypair.random();
    const signed = await challengeAndSign(wallet);

    const res = await request(app).post('/api/authors/session').send({ transaction: signed });
    expect(res.status).toBe(200);
    expect(res.body.wallet).toBe(wallet.publicKey());
    const claims = jwtService.verifyAuthorToken(res.body.token);
    expect(claims?.sub).toBe(wallet.publicKey());
    expect(claims?.aud).toBe('author');
  });

  it('includes authorId and displayName when the wallet already owns papers', async () => {
    const wallet = Keypair.random();
    getAuthorStore().upsert({ id: 'etzel', wallet: wallet.publicKey(), displayName: 'Etzel Garrido' });
    const signed = await challengeAndSign(wallet);

    const res = await request(app).post('/api/authors/session').send({ transaction: signed });
    expect(res.status).toBe(200);
    expect(res.body.authorId).toBe('etzel');
    expect(res.body.displayName).toBe('Etzel Garrido');
  });

  it('refuses the session when the wallet has no USDC trustline', async () => {
    mockedTrustline.mockResolvedValue(false);
    const wallet = Keypair.random();
    const signed = await challengeAndSign(wallet);

    const res = await request(app).post('/api/authors/session').send({ transaction: signed });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('NO_TRUSTLINE');
  });

  it('refuses the session when the challenge is not signed by the wallet', async () => {
    const wallet = Keypair.random();
    const challenge = await request(app)
      .post('/api/authors/challenge')
      .send({ wallet: wallet.publicKey() });
    // Se manda el reto sin la firma de la wallet.
    const res = await request(app)
      .post('/api/authors/session')
      .send({ transaction: challenge.body.transaction });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('CHALLENGE_INVALID');
  });

  it('rejects a session request without a transaction', async () => {
    const res = await request(app).post('/api/authors/session').send({});
    expect(res.status).toBe(400);
  });
});
