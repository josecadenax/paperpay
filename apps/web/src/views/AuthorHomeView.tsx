'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { COPY } from '@/lib/copy'
import { clearAuthorSession, readAuthorSession, type AuthorSession } from '@/services/authorSession'

const cardClass = 'rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]'

/*
 * Casa del autor tras iniciar sesión (E5, #77). Por ahora muestra la sesión y un
 * estado vacío; la publicación de artículos y el cobro llegan en el siguiente paso (E4).
 * Si no hay sesión guardada, manda al login: esta ruta no se ve sin identidad probada.
 */
export function AuthorHomeView() {
  const { authorHome } = COPY
  const router = useRouter()
  const [session, setSession] = useState<AuthorSession | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const saved = readAuthorSession()
    if (!saved) {
      router.replace('/autor/login')
      return
    }
    setSession(saved)
    setReady(true)
  }, [router])

  function handleLogout() {
    clearAuthorSession()
    router.replace('/autor/login')
  }

  if (!ready || !session) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6" aria-busy="true">
        <p className="text-sm text-muted-foreground">{authorHome.loading}</p>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <div className="mb-8 flex flex-col gap-3">
        <span className="inline-flex w-fit items-center gap-2 rounded-full bg-success-bg px-3 py-1 text-xs font-semibold text-success-strong">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          {authorHome.sessionBadge}
        </span>
        <h1 className="font-display text-3xl font-semibold text-foreground">
          {session.displayName || authorHome.titleFallback}
        </h1>
      </div>

      <div className={`${cardClass} mb-6 p-6`}>
        <p className="mb-1 text-sm text-muted-foreground">{authorHome.walletLabel}</p>
        <p className="font-mono text-sm break-all text-foreground">{session.wallet}</p>
      </div>

      <div className={`${cardClass} mb-8 p-6`}>
        <h2 className="mb-2 font-display text-base font-semibold text-foreground">{authorHome.emptyTitle}</h2>
        <p className="mb-2 text-sm text-muted-foreground">{authorHome.emptyBody}</p>
        <p className="text-xs text-muted-foreground">{authorHome.comingSoon}</p>
      </div>

      <button
        type="button"
        onClick={handleLogout}
        className="min-h-[48px] w-full rounded-xl border border-border px-6 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted"
      >
        {authorHome.logout}
      </button>
    </main>
  )
}
