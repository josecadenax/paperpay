/**
 * Pago real de punta a punta por el contrato de reparto en Testnet (#75). SÍ mueve fondos de
 * prueba: crea un lector desechable (Friendbot + 1 USDC comprado en el DEX de Testnet) y paga
 * un artículo por el contrato, como lo haría la web con Freighter.
 *
 *   SELF_SETTLE=true SPLITTER_CONTRACT_ID=C... STELLAR_TREASURY_PUBLIC_KEY=G... \
 *   DATABASE_PATH=/tmp/paperpay-e2e.db pnpm --filter @paperpay/api test:splitter
 *
 * Levanta la API en este proceso y recorre: 402 con el contrato → simulación y firma de `pay`
 * → PAYMENT-SIGNATURE → 200 con JWT. Después compara en Horizon lo que movió el contrato.
 */
import {
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from '@stellar/stellar-sdk';
import {
  STELLAR_NETWORK,
  USDC_TESTNET_ISSUER,
  X402PaymentRequiredHeader,
  X402PaymentSignatureHeader,
  parseStroops,
} from '@paperpay/shared';
import { config } from '../src/config';
import { server } from '../src/index';
import { getPaymentStore } from '../src/store/payments.store';

const baseUrl = process.env.API_URL || `http://127.0.0.1:${config.port}`;
const paperId = process.env.PAPER_ID || 'autonomous-ai-micropayments';
const USDC = new Asset('USDC', USDC_TESTNET_ISSUER);
const horizon = new Horizon.Server(config.horizonUrl);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function createReader(): Promise<Keypair> {
  const reader = Keypair.random();
  const friendbot = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(reader.publicKey())}`);
  assert(friendbot.ok, `Friendbot respondió ${friendbot.status}`);
  const account = await horizon.loadAccount(reader.publicKey());
  const tx = new TransactionBuilder(account, { fee: String(Number(BASE_FEE) * 10), networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: USDC }))
    .addOperation(Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: '50',
      destination: reader.publicKey(),
      destAsset: USDC,
      destAmount: '1',
      path: [],
    }))
    .setTimeout(60)
    .build();
  tx.sign(reader);
  await horizon.submitTransaction(tx);
  return reader;
}

async function run() {
  assert(config.splitterContractId, 'Falta SPLITTER_CONTRACT_ID');
  assert(config.selfSettle, 'Este script necesita SELF_SETTLE=true');
  const reader = await createReader();

  const path = `${baseUrl}/api/papers/${encodeURIComponent(paperId)}`;
  const locked = await fetch(path);
  assert(locked.status === 402, `Se esperaba 402, llegó ${locked.status}`);
  const required = JSON.parse(Buffer.from(locked.headers.get('payment-required') ?? '', 'base64').toString()) as X402PaymentRequiredHeader;
  const terms = required.accepts[0];
  const splitter = terms?.extra?.splitter;
  assert(splitter?.contractId === config.splitterContractId, 'El 402 no ofrece el contrato de reparto');

  // Lo mismo que hace la web (apps/web/src/services/stellarPayment.ts) antes de abrir Freighter.
  const soroban = new rpc.Server(config.rpcUrl);
  const unsigned = new TransactionBuilder(await soroban.getAccount(reader.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(new Contract(splitter.contractId).call(
      'pay',
      new Address(reader.publicKey()).toScVal(),
      nativeToScVal(paperId, { type: 'string' }),
      new Address(splitter.publisher).toScVal(),
      nativeToScVal(BigInt(terms.amount), { type: 'i128' }),
    ))
    .setTimeout(120)
    .build();
  const prepared = await soroban.prepareTransaction(unsigned);
  prepared.sign(reader);

  const signature: X402PaymentSignatureHeader = {
    scheme: 'exact',
    network: STELLAR_NETWORK,
    signerPublicKey: reader.publicKey(),
    signature: prepared.toXDR(),
  };
  const paid = await fetch(path, {
    headers: { 'payment-signature': Buffer.from(JSON.stringify(signature)).toString('base64') },
  });
  const body = (await paid.json()) as { paper?: { fullContentMarkdown?: string }; accessToken?: string; txHash?: string; message?: string };
  assert(paid.status === 200, `Pago respondió ${paid.status}: ${body.message}`);
  assert(body.paper?.fullContentMarkdown && body.accessToken && body.txHash, 'El 200 no trae artículo, JWT y hash');

  const withJwt = await fetch(path, { headers: { authorization: `Bearer ${body.accessToken}` } });
  const stored = getPaymentStore().get(body.txHash);
  const ops = (await (await fetch(`${config.horizonUrl}/transactions/${body.txHash}/operations`)).json()) as {
    _embedded: { records: Array<{ asset_balance_changes?: Array<{ to: string; amount: string }> }> };
  };
  const transfers = (ops._embedded.records[0]?.asset_balance_changes ?? []).map((c) => ({ to: c.to, amount: c.amount }));

  console.log(JSON.stringify({
    contract: splitter.contractId,
    paperId,
    publisher: splitter.publisher,
    reader: reader.publicKey(),
    txHash: body.txHash,
    jwtReentry: withJwt.status,
    stored: stored ? { paperId: stored.paperId, amountStroops: stored.amountStroops, method: stored.method } : null,
    transfers,
  }, null, 2));

  assert(withJwt.status === 200, 'El JWT no reabre el artículo');
  assert(stored?.paperId === paperId && stored.amountStroops === terms.amount, 'El pago no quedó en el almacén');
  const total = transfers.reduce((sum, t) => sum + (parseStroops(t.amount) ?? BigInt(0)), BigInt(0));
  assert(total === BigInt(terms.amount), `El contrato cobró ${total} stroops y el precio es ${terms.amount}`);
  console.log('✅ Pago por contrato en Testnet: 402 → pay → 200 con JWT, guardado y repartido.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
