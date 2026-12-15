import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/config';
import {
  PaymentVerificationError,
  PaymentVerificationService,
} from '../../src/services/payment-verification.service';
import { openDatabase } from '../../src/store/database';
import { PaymentStore } from '../../src/store/payments.store';

const treasury = 'GTREASURY';
const signer = 'GCLIENT';
const paperId = 'autonomous-ai-micropayments';
const txHash = 'a'.repeat(64);
const amountStroops = '5000000';

/** Cada prueba con su propio almacén en memoria: los hashes no se cruzan entre pruebas. */
function freshStore(file = ':memory:'): PaymentStore {
  return new PaymentStore(openDatabase(file));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function validOperations() {
  return {
    _embedded: {
      records: [{
        type: 'payment',
        from: signer,
        to: treasury,
        amount: '0.5000000',
        asset_type: 'credit_alphanum4',
        asset_code: 'USDC',
        asset_issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      }],
    },
  };
}

describe('PaymentVerificationService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('accepts one recent, successful exact USDC payment and allows an idempotent retry', async () => {
    const previousTreasury = config.stellarTreasuryPublicKey;
    config.stellarTreasuryPublicKey = treasury;
    const service = new PaymentVerificationService(freshStore());
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ successful: true, created_at: new Date().toISOString(), source_account: signer }))
      .mockResolvedValueOnce(json(validOperations()));

    try {
      await expect(service.verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops })).resolves.toEqual({
        txHash, signerPublicKey: signer, paperId, amountStroops,
      });
      await expect(service.verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops })).resolves.toEqual({
        txHash, signerPublicKey: signer, paperId, amountStroops,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      config.stellarTreasuryPublicKey = previousTreasury;
    }
  });

  it('rejects a payment whose amount is not exactly 0.50 USDC', async () => {
    const previousTreasury = config.stellarTreasuryPublicKey;
    config.stellarTreasuryPublicKey = treasury;
    const service = new PaymentVerificationService(freshStore());
    const operations = validOperations();
    operations._embedded.records[0].amount = '0.5000001';
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ successful: true, created_at: new Date().toISOString(), source_account: signer }))
      .mockResolvedValueOnce(json(operations));

    try {
      await expect(service.verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops }))
        .rejects.toMatchObject<Partial<PaymentVerificationError>>({ status: 402 });
    } finally {
      config.stellarTreasuryPublicKey = previousTreasury;
    }
  });

  it('does not let a verified hash unlock a different paper', async () => {
    const previousTreasury = config.stellarTreasuryPublicKey;
    config.stellarTreasuryPublicKey = treasury;
    const service = new PaymentVerificationService(freshStore());
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ successful: true, created_at: new Date().toISOString(), source_account: signer }))
      .mockResolvedValueOnce(json(validOperations()));

    try {
      await service.verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops });
      await expect(service.verifyByHash({ txHash, signerPublicKey: signer, paperId: 'another-paper', amountStroops }))
        .rejects.toMatchObject<Partial<PaymentVerificationError>>({ status: 409 });
    } finally {
      config.stellarTreasuryPublicKey = previousTreasury;
    }
  });

  it('returns a retryable 502 when Horizon times out', async () => {
    const service = new PaymentVerificationService(freshStore());
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'));

    await expect(service.verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops }))
      .rejects.toMatchObject<Partial<PaymentVerificationError>>({ status: 502 });
    expect(timeout).toHaveBeenCalledWith(8000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns a retryable 502 when Horizon sends invalid JSON', async () => {
    const service = new PaymentVerificationService(freshStore());
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('not JSON', { status: 200 }));

    await expect(service.verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops }))
      .rejects.toMatchObject<Partial<PaymentVerificationError>>({ status: 502 });
  });
});

describe('PaymentVerificationService con el almacén durable (#66)', () => {
  const dirs: string[] = [];
  let previousTreasury = config.stellarTreasuryPublicKey;

  function mockHorizon(operations = validOperations()) {
    return vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ successful: true, created_at: new Date().toISOString(), source_account: signer }))
      .mockResolvedValueOnce(json(operations));
  }

  function setTreasury() {
    previousTreasury = config.stellarTreasuryPublicKey;
    config.stellarTreasuryPublicKey = treasury;
  }

  afterEach(() => {
    config.stellarTreasuryPublicKey = previousTreasury;
    vi.restoreAllMocks();
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it('guarda el pago verificado con su wallet, artículo, monto y método', async () => {
    setTreasury();
    const store = freshStore();
    mockHorizon();

    await new PaymentVerificationService(store).verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops });

    expect(store.get(txHash)).toMatchObject({
      txHash, paperId, payer: signer, amountStroops: '5000000', method: 'pollar',
    });
  });

  it('guarda el precio del artículo que se cobró, no el precio por defecto (E2)', async () => {
    setTreasury();
    const store = freshStore();
    const operations = validOperations();
    operations._embedded.records[0].amount = '0.7500000';
    mockHorizon(operations);

    await new PaymentVerificationService(store).verifyByHash({
      txHash, signerPublicKey: signer, paperId, amountStroops: '7500000',
    });

    expect(store.get(txHash)?.amountStroops).toBe('7500000');
  });

  it('reconoce el mismo hash después de reiniciar, sin volver a consultar Horizon', async () => {
    setTreasury();
    const dir = mkdtempSync(path.join(tmpdir(), 'paperpay-verify-'));
    dirs.push(dir);
    const file = path.join(dir, 'paperpay.db');
    mockHorizon();
    await new PaymentVerificationService(freshStore(file)).verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops });
    vi.restoreAllMocks();

    // "Reinicio": otra instancia del servicio sobre el mismo archivo.
    const fetchAfterRestart = vi.spyOn(globalThis, 'fetch');
    const restarted = new PaymentVerificationService(freshStore(file));
    await expect(restarted.verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops })).resolves.toEqual({
      txHash, signerPublicKey: signer, paperId, amountStroops,
    });
    await expect(restarted.verifyByHash({ txHash, signerPublicKey: signer, paperId: 'another-paper', amountStroops }))
      .rejects.toMatchObject<Partial<PaymentVerificationError>>({ status: 409 });
    expect(fetchAfterRestart).not.toHaveBeenCalled();
  });

  it('no deja que otra wallet use un hash ya verificado', async () => {
    setTreasury();
    const service = new PaymentVerificationService(freshStore());
    mockHorizon();
    await service.verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops });

    await expect(service.verifyByHash({ txHash, signerPublicKey: 'GOTHERWALLET', paperId, amountStroops }))
      .rejects.toMatchObject<Partial<PaymentVerificationError>>({ status: 409 });
  });

  it.each([
    ['un monto menor', { amount: '0.4999999' }],
    ['otro activo', { asset_code: 'USDT' }],
    ['otro emisor de USDC', { asset_issuer: 'GFAKEISSUER' }],
    ['otro destino', { to: 'GSOMEONEELSE' }],
  ])('rechaza un pago con %s y no lo guarda', async (_label, change) => {
    setTreasury();
    const store = freshStore();
    const operations = validOperations();
    Object.assign(operations._embedded.records[0], change);
    mockHorizon(operations);

    await expect(new PaymentVerificationService(store).verifyByHash({ txHash, signerPublicKey: signer, paperId, amountStroops }))
      .rejects.toMatchObject<Partial<PaymentVerificationError>>({ status: 402 });
    expect(store.get(txHash)).toBeUndefined();
  });
});
