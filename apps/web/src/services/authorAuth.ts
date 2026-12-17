import type {
  AuthorChallengeResponse,
  AuthorSessionResponse,
} from '@paperpay/shared'
import { PaywallError } from '@/lib/errors'
import { connectWallet, isFreighter, signTxXdr } from './wallet'
import { saveAuthorSession } from './authorSession'

// Vacío = mismo dominio: next.config reenvía /api/* al backend (igual que editorial.ts).
const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '')

/** Paso 1: pide un reto SEP-10 para la wallet. */
async function requestChallenge(wallet: string): Promise<AuthorChallengeResponse> {
  const res = await fetch(`${API_BASE}/api/authors/challenge`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new PaywallError('PAYMENT_FAILED', `challenge → ${res.status}`)
  return (await res.json()) as AuthorChallengeResponse
}

/** Paso 2: envía el reto firmado y abre la sesión del autor. */
async function createSession(signedXdr: string): Promise<AuthorSessionResponse> {
  const res = await fetch(`${API_BASE}/api/authors/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ transaction: signedXdr }),
    signal: AbortSignal.timeout(20_000),
  })
  if (res.ok) return (await res.json()) as AuthorSessionResponse

  // La wallet necesita trustline de USDC para cobrar; el servidor lo responde así.
  if (res.status === 409) throw new PaywallError('NO_TRUSTLINE')
  if (res.status === 401) throw new PaywallError('USER_REJECTED', 'El reto no quedó firmado por la wallet.')
  throw new PaywallError('PAYMENT_FAILED', `session → ${res.status}`)
}

/**
 * Login del autor con Freighter: conecta la wallet, pide un reto, lo firma (sin mover
 * fondos) y abre la sesión. Hoy solo Freighter: una wallet custodial de Pollar no
 * puede firmar un reto que no se envía a la red (#77).
 */
export async function loginAuthorWithFreighter(): Promise<AuthorSessionResponse> {
  if (!isFreighter()) throw new PaywallError('NO_WALLET', 'El login de autor requiere Freighter por ahora.')

  const { address } = await connectWallet()
  const challenge = await requestChallenge(address)
  const signedXdr = await signTxXdr(challenge.transaction, address)
  const session = await createSession(signedXdr)

  saveAuthorSession(session)
  return session
}
