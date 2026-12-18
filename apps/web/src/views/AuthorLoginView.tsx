'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { COPY } from '@/lib/copy'
import { PaywallError } from '@/lib/errors'
import type { PaywallErrorCode } from '@/lib/types'
import { ErrorAlert } from '@/components/ErrorAlert'
import { loginAuthorWithFreighter } from '@/services/authorAuth'
import { readAuthorSession } from '@/services/authorSession'

type Status = 'idle' | 'connecting' | 'awaitingSignature' | 'verifying' | 'error'

const cardClass = 'rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]'

export function AuthorLoginView() {
  const { authorLogin } = COPY
  const router = useRouter()
  const [status, setStatus] = useState<Status>('idle')
  const [errorCode, setErrorCode] = useState<PaywallErrorCode>('PAYMENT_FAILED')

  // Si ya hay sesión abierta, el login no es el destino: va directo al panel.
  useEffect(() => {
    if (readAuthorSession()) router.replace('/author')
  }, [router])

  async function handleLogin() {
    setStatus('connecting')
    try {
      // La firma del reto es el paso visible en Freighter: se marca antes de pedirla.
      setStatus('awaitingSignature')
      await loginAuthorWithFreighter()
      setStatus('verifying')
      router.replace('/author')
    } catch (err) {
      setErrorCode(err instanceof PaywallError ? err.code : 'PAYMENT_FAILED')
      setStatus('error')
    }
  }

  const busy = status === 'connecting' || status === 'awaitingSignature' || status === 'verifying'
  const busyLabel =
    status === 'connecting' ? authorLogin.connecting
    : status === 'awaitingSignature' ? authorLogin.awaitingSignature
    : authorLogin.verifying

  return (
    <main className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <h1 className="mb-1 font-display text-3xl font-semibold text-foreground">{authorLogin.title}</h1>
      <p className="mb-8 text-sm text-muted-foreground">{authorLogin.subtitle}</p>

      <div className={`${cardClass} p-6`}>
        <h2 className="mb-3 font-display text-base font-semibold text-foreground">{authorLogin.explainTitle}</h2>
        <ol className="mb-6 space-y-3">
          {authorLogin.explain.map((step, i) => (
            <li key={i} className="flex gap-3 text-sm text-muted-foreground">
              <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                {i + 1}
              </span>
              <span className="pt-0.5">{step}</span>
            </li>
          ))}
        </ol>

        {status === 'error' && (
          <div className="mb-4">
            <ErrorAlert code={errorCode} messages={authorLogin.errors} onAction={() => setStatus('idle')} />
          </div>
        )}

        <button
          type="button"
          onClick={handleLogin}
          disabled={busy}
          aria-busy={busy}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-60"
        >
          {busy ? busyLabel : status === 'error' ? authorLogin.retry : authorLogin.connectButton}
        </button>

        <p className="mt-4 text-center text-xs text-muted-foreground">{authorLogin.pollarNote}</p>
      </div>
    </main>
  )
}
