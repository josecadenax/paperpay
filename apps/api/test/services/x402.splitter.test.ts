import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from '@stellar/stellar-sdk';
import { USDC_TESTNET_ISSUER, X402PaymentSignatureHeader } from '@paperpay/shared';
import { config } from '../../src/config';
import { x402Service } from '../../src/services/x402.service';

const CONTRACT = 'CDE74TBPPVOQLAU4KQBRPS7QFHU3LG7XFX3T345EHYVDXZXPK5JGENIN';
const OTHER_CONTRACT = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const TREASURY = Keypair.random().publicKey();
const PUBLISHER = Keypair.random().publicKey();
const PAPER = 'autonomous-ai-micropayments';
const PRICE = '5000000';
const TX_HASH = 'f'.repeat(64);

interface PayArgs {
  contractId?: string;
  fn?: string;
  payer?: string;
  paperId?: string;
  publisher?: string;
  amount?: bigint;
}

/** Sobre firmado como el que arma la web: una sola llamada a `pay`, con el lector como origen. */
function signedPay(reader: Keypair, args: PayArgs = {}): X402PaymentSignatureHeader {
  const tx = new TransactionBuilder(new Account(reader.publicKey(), '1'), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(new Contract(args.contractId ?? CONTRACT).call(
      args.fn ?? 'pay',
      new Address(args.payer ?? reader.publicKey()).toScVal(),
      nativeToScVal(args.paperId ?? PAPER, { type: 'string' }),
      new Address(args.publisher ?? PUBLISHER).toScVal(),
      nativeToScVal(args.amount ?? BigInt(PRICE), { type: 'i128' }),
    ))
    .setTimeout(120)
    .build();
  tx.sign(reader);
  return { scheme: 'exact', network: 'stellar:testnet', signerPublicKey: reader.publicKey(), signature: tx.toXDR() };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function transfer(from: string, to: string, amount: string) {
  return { type: 'transfer', from, to, amount, asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: USDC_TESTNET_ISSUER };
}

/** Horizon con la transacción confirmada y las transferencias que hizo el contrato. */
function mockHorizon(changes: ReturnType<typeof transfer>[], successful = true) {
  return vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(json({ hash: TX_HASH, successful }))
    .mockResolvedValueOnce(json({ _embedded: { records: [{ type: 'invoke_host_function', asset_balance_changes: changes }] } }));
}

describe('X402Service con el contrato de reparto (#75)', () => {
  const previous = { splitter: config.splitterContractId, treasury: config.stellarTreasuryPublicKey };
  let send: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    config.splitterContractId = CONTRACT;
    config.stellarTreasuryPublicKey = TREASURY;
    send = vi.spyOn(rpc.Server.prototype, 'sendTransaction')
      .mockResolvedValue({ status: 'PENDING', hash: TX_HASH } as unknown as rpc.Api.SendTransactionResponse);
  });

  afterEach(() => {
    config.splitterContractId = previous.splitter;
    config.stellarTreasuryPublicKey = previous.treasury;
    vi.restoreAllMocks();
  });

  it('el 402 ofrece el contrato y la editorial del artículo', () => {
    const extra = x402Service.createPaymentRequirement(PAPER, 'Título', PRICE, PUBLISHER).accepts[0].extra;
    expect(extra?.splitter).toEqual({ contractId: CONTRACT, publisher: PUBLISHER });
  });

  it('sin contrato configurado, el 402 sigue pidiendo el pago directo', () => {
    config.splitterContractId = '';
    const extra = x402Service.createPaymentRequirement(PAPER, 'Título', PRICE, PUBLISHER).accepts[0].extra;
    expect(extra?.splitter).toBeUndefined();
  });

  it('liquida `pay` y confirma en Horizon el 98% a la editorial y el 2% a la tesorería', async () => {
    const reader = Keypair.random();
    mockHorizon([transfer(reader.publicKey(), PUBLISHER, '0.4900000'), transfer(reader.publicKey(), TREASURY, '0.0100000')]);

    await expect(x402Service.settlePayment(signedPay(reader), PAPER, PRICE, PUBLISHER))
      .resolves.toEqual({ success: true, txHash: TX_HASH, publisherStroops: '4900000' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('acepta que la editorial sea la tesorería mientras el autor no tenga wallet propia', async () => {
    const reader = Keypair.random();
    mockHorizon([transfer(reader.publicKey(), TREASURY, '0.4900000'), transfer(reader.publicKey(), TREASURY, '0.0100000')]);

    await expect(x402Service.settlePayment(signedPay(reader, { publisher: TREASURY }), PAPER, PRICE, TREASURY))
      .resolves.toMatchObject({ success: true, publisherStroops: '5000000' });
  });

  it('devuelve lo que la red entregó a la editorial, con el redondeo del contrato', async () => {
    const reader = Keypair.random();
    // Un reparto distinto del 98% exacto: el dato tiene que salir de la red, no de
    // una multiplicación.
    mockHorizon([transfer(reader.publicKey(), PUBLISHER, '0.4899999'), transfer(reader.publicKey(), TREASURY, '0.0100001')]);

    await expect(x402Service.settlePayment(signedPay(reader), PAPER, PRICE, PUBLISHER))
      .resolves.toMatchObject({ publisherStroops: '4899999' });
  });

  it.each<[string, PayArgs, RegExp]>([
    ['otro contrato', { contractId: OTHER_CONTRACT }, /contrato de reparto/],
    ['otra función', { fn: 'split' }, /contrato de reparto/],
    ['otro artículo', { paperId: 'otro-articulo' }, /otro artículo/],
    ['otra editorial', { publisher: Keypair.random().publicKey() }, /editorial/],
    ['un monto menor', { amount: BigInt(4_999_999) }, /precio del artículo/],
    ['otro pagador', { payer: Keypair.random().publicKey() }, /pagador/],
  ])('rechaza sin enviar a la red un `pay` con %s', async (_label, args, message) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(x402Service.settlePayment(signedPay(Keypair.random(), args), PAPER, PRICE, PUBLISHER))
      .rejects.toThrow(message);
    expect(send).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rechaza un sobre firmado por otra wallet que la declarada', async () => {
    const payload = { ...signedPay(Keypair.random()), signerPublicKey: Keypair.random().publicKey() };
    await expect(x402Service.settlePayment(payload, PAPER, PRICE, PUBLISHER)).rejects.toThrow(/origen/);
    expect(send).not.toHaveBeenCalled();
  });

  it('rechaza un pago por contrato si la API no tiene contrato configurado', async () => {
    config.splitterContractId = '';
    await expect(x402Service.settlePayment(signedPay(Keypair.random()), PAPER, PRICE, PUBLISHER))
      .rejects.toThrow(/no cobra por contrato/);
    expect(send).not.toHaveBeenCalled();
  });

  it('no da acceso si la red rechaza la transacción', async () => {
    send.mockResolvedValueOnce({ status: 'ERROR', hash: TX_HASH } as unknown as rpc.Api.SendTransactionResponse);
    await expect(x402Service.settlePayment(signedPay(Keypair.random()), PAPER, PRICE, PUBLISHER))
      .rejects.toThrow(/no aceptó/);
  });

  it('no da acceso si la transacción falló en la red', async () => {
    mockHorizon([], false);
    await expect(x402Service.settlePayment(signedPay(Keypair.random()), PAPER, PRICE, PUBLISHER))
      .rejects.toThrow(/falló en la red/);
  });

  it('no da acceso si el contrato movió fondos a una cuenta inesperada', async () => {
    const reader = Keypair.random();
    mockHorizon([transfer(reader.publicKey(), Keypair.random().publicKey(), '0.4900000'), transfer(reader.publicKey(), TREASURY, '0.0100000')]);
    await expect(x402Service.settlePayment(signedPay(reader), PAPER, PRICE, PUBLISHER))
      .rejects.toThrow(/distintos de los esperados/);
  });

  it('no da acceso si el total cobrado no es el precio', async () => {
    const reader = Keypair.random();
    mockHorizon([transfer(reader.publicKey(), PUBLISHER, '0.4900000')]);
    await expect(x402Service.settlePayment(signedPay(reader), PAPER, PRICE, PUBLISHER))
      .rejects.toThrow(/precio exacto/);
  });
});
