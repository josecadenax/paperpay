import {
  STELLAR_HORIZON_URL,
  STELLAR_NETWORK_PASSPHRASE,
  STELLAR_RPC_URL,
  USDC_TESTNET_ISSUER,
  type X402SplitterTerms,
} from '@paperpay/shared'
import { PaywallError } from '@/lib/errors'

/*
 * Construye la transacción clásica de pago que el backend espera:
 * un payment de USDC (issuer de Circle) del lector a la tesorería.
 * El frontend SOLO la construye y la firma; el backend la envía a Stellar.
 */

const STROOPS_PER_UNIT = 10_000_000

export interface PaymentTerms {
  payTo: string
  amountStroops: string
}

export async function buildPaymentXdr(payerAddress: string, terms: PaymentTerms): Promise<string> {
  // Import diferido: el SDK solo se carga cuando de verdad se va a pagar con Freighter.
  const { Horizon, TransactionBuilder, Networks, Operation, Asset, BASE_FEE } = await import('@stellar/stellar-sdk')

  const server = new Horizon.Server(STELLAR_HORIZON_URL)
  const account = await server.loadAccount(payerAddress)

  const usdc = new Asset('USDC', USDC_TESTNET_ISSUER)
  const amount = (Number(terms.amountStroops) / STROOPS_PER_UNIT).toFixed(7)

  const tx = new TransactionBuilder(account, {
    fee: String(Number(BASE_FEE) * 10),
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.payment({ destination: terms.payTo, asset: usdc, amount }))
    .setTimeout(120)
    .build()

  return tx.toXDR()
}

export interface SplitterPaymentTerms {
  paperId: string
  amountStroops: string
  splitter: X402SplitterTerms
}

// Errores del contrato del USDC (SAC) que vuelven en la simulación: saldo (#10) y trustline (#13).
const SAC_BALANCE_ERROR = /Error\(Contract, #10\)/
const SAC_TRUSTLINE_ERROR = /Error\(Contract, #13\)/

/*
 * Construye la llamada a `pay` del contrato de reparto (#75): el USDC sale del lector
 * y el contrato lo reparte en la misma transacción, 98% a la editorial y 2% a la
 * tesorería. La simulación del RPC agrega los recursos y la autorización del lector;
 * el frontend SOLO la firma y el backend la envía.
 */
export async function buildSplitterPaymentXdr(payerAddress: string, terms: SplitterPaymentTerms): Promise<string> {
  const { rpc, TransactionBuilder, Networks, Contract, Address, nativeToScVal, BASE_FEE } = await import('@stellar/stellar-sdk')

  const server = new rpc.Server(STELLAR_RPC_URL)
  const account = await server.getAccount(payerAddress)
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(
      new Contract(terms.splitter.contractId).call(
        'pay',
        new Address(payerAddress).toScVal(),
        nativeToScVal(terms.paperId, { type: 'string' }),
        new Address(terms.splitter.publisher).toScVal(),
        nativeToScVal(BigInt(terms.amountStroops), { type: 'i128' }),
      ),
    )
    .setTimeout(120)
    .build()

  try {
    return (await server.prepareTransaction(tx)).toXDR()
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    if (SAC_BALANCE_ERROR.test(detail)) throw new PaywallError('INSUFFICIENT_FUNDS', detail)
    if (SAC_TRUSTLINE_ERROR.test(detail)) throw new PaywallError('NO_TRUSTLINE', detail)
    throw new PaywallError('PAYMENT_FAILED', detail)
  }
}

export { STELLAR_NETWORK_PASSPHRASE }
