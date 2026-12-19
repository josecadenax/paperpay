'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { AuthorArticle } from '@paperpay/shared'
import { COPY } from '@/lib/copy'
import { clearAuthorSession, readAuthorSession, type AuthorSession } from '@/services/authorSession'
import { AuthorArticleError, deleteArticle, listMyArticles, uploadArticlePdf } from '@/services/authorArticles'

const cardClass = 'rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]'

type ListState = 'loading' | 'ready' | 'error'

/*
 * Casa del autor tras iniciar sesión (E5/E4). Muestra la wallet de cobro y lista
 * sus artículos (vacío mientras no publique), con acceso a publicar uno nuevo.
 * Si no hay sesión guardada, manda al login: esta ruta no se ve sin identidad probada.
 */
export function AuthorHomeView() {
  const { authorHome } = COPY
  const router = useRouter()
  const [session, setSession] = useState<AuthorSession | null>(null)
  const [articles, setArticles] = useState<AuthorArticle[]>([])
  const [listState, setListState] = useState<ListState>('loading')
  // Subida del PDF que faltaba, por artículo: solo una a la vez.
  const [uploadingId, setUploadingId] = useState<string | null>(null)
  const [uploadErrorId, setUploadErrorId] = useState<string | null>(null)
  // Borrado, por artículo.
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteErrorId, setDeleteErrorId] = useState<string | null>(null)

  const loadArticles = useCallback(
    async (token: string) => {
      setListState('loading')
      try {
        setArticles(await listMyArticles(token))
        setListState('ready')
      } catch (err) {
        // Un token caducado deja de servir: se cierra la sesión y se manda al login.
        if (err instanceof AuthorArticleError && err.kind === 'session') {
          clearAuthorSession()
          router.replace('/author/login')
          return
        }
        setListState('error')
      }
    },
    [router],
  )

  useEffect(() => {
    const saved = readAuthorSession()
    if (!saved) {
      router.replace('/author/login')
      return
    }
    setSession(saved)
    void loadArticles(saved.token)
  }, [router, loadArticles])

  function handleLogout() {
    clearAuthorSession()
    router.replace('/author/login')
  }

  // Sube el PDF que le faltaba a un artículo ya creado y recarga la lista.
  async function handleUploadPdf(articleId: string, file: File | undefined) {
    if (!file || !session || uploadingId) return
    setUploadingId(articleId)
    setUploadErrorId(null)
    try {
      await uploadArticlePdf(session.token, articleId, file)
      await loadArticles(session.token)
    } catch (err) {
      if (err instanceof AuthorArticleError && err.kind === 'session') {
        clearAuthorSession()
        router.replace('/author/login')
        return
      }
      setUploadErrorId(articleId)
    } finally {
      setUploadingId(null)
    }
  }

  // Borra un artículo tras confirmar; es irreversible, por eso se pregunta.
  async function handleDelete(articleId: string) {
    if (!session || deletingId) return
    if (!window.confirm(authorHome.deleteConfirm)) return
    setDeletingId(articleId)
    setDeleteErrorId(null)
    try {
      await deleteArticle(session.token, articleId)
      await loadArticles(session.token)
    } catch (err) {
      if (err instanceof AuthorArticleError && err.kind === 'session') {
        clearAuthorSession()
        router.replace('/author/login')
        return
      }
      setDeleteErrorId(articleId)
    } finally {
      setDeletingId(null)
    }
  }

  if (!session) {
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

      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="font-display text-base font-semibold text-foreground">{authorHome.articlesTitle}</h2>
        <Link
          href="/author/publish"
          className="inline-flex min-h-[48px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
        >
          {authorHome.publishCta}
        </Link>
      </div>

      {listState === 'loading' && (
        <div className={`${cardClass} mb-8 p-6`} aria-busy="true">
          <p className="text-sm text-muted-foreground">{authorHome.loading}</p>
        </div>
      )}

      {listState === 'error' && (
        <div className={`${cardClass} mb-8 p-6`} role="alert">
          <p className="mb-3 text-sm text-muted-foreground">{authorHome.listError}</p>
          <button
            type="button"
            onClick={() => void loadArticles(session.token)}
            className="min-h-[44px] rounded-xl border border-border px-5 text-sm font-medium text-foreground transition-colors hover:border-border-strong"
          >
            {authorHome.retry}
          </button>
        </div>
      )}

      {listState === 'ready' && articles.length === 0 && (
        <div className={`${cardClass} mb-8 p-6`}>
          <h3 className="mb-2 font-display text-base font-semibold text-foreground">{authorHome.emptyTitle}</h3>
          <p className="text-sm text-muted-foreground">{authorHome.emptyBody}</p>
        </div>
      )}

      {listState === 'ready' && articles.length > 0 && (
        <ul className="mb-8 flex flex-col gap-3">
          {articles.map((article) => (
            <li key={article.id} className={`${cardClass} p-5`}>
              <div className="mb-2 flex items-start justify-between gap-3">
                <h3 className="font-display text-base font-semibold text-foreground">{article.title}</h3>
                <span
                  className={`inline-flex flex-shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                    article.hasPdf
                      ? 'bg-success-bg text-success-strong'
                      : 'border border-border text-muted-foreground'
                  }`}
                >
                  {article.hasPdf ? authorHome.pdfReady : authorHome.pdfPending}
                </span>
              </div>
              <p className="mb-3 line-clamp-2 text-sm text-muted-foreground">{article.abstract}</p>
              <p className="text-xs text-muted-foreground">
                {authorHome.priceLabel}: <span className="font-mono text-foreground">${article.priceUsdc.toFixed(2)} USDC</span>
              </p>
              {!article.hasPdf && (
                <div className="mt-4 border-t border-border pt-4">
                  <p className="mb-3 text-xs text-muted-foreground">{authorHome.uploadPdfHint}</p>
                  <label
                    className={`inline-flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover ${
                      uploadingId === article.id ? 'cursor-wait opacity-70' : ''
                    } ${uploadingId && uploadingId !== article.id ? 'pointer-events-none opacity-50' : ''}`}
                    aria-busy={uploadingId === article.id}
                  >
                    <input
                      type="file"
                      accept="application/pdf"
                      className="sr-only"
                      disabled={Boolean(uploadingId)}
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0]
                        // Se limpia para poder reelegir el mismo archivo tras un error.
                        e.currentTarget.value = ''
                        void handleUploadPdf(article.id, file)
                      }}
                    />
                    {uploadingId === article.id ? authorHome.uploadingPdf : authorHome.uploadPdf}
                  </label>
                  {uploadErrorId === article.id && (
                    <p role="alert" className="mt-2 text-xs text-error">
                      {authorHome.uploadError}
                    </p>
                  )}
                </div>
              )}

              <div className="mt-4 flex items-center gap-3 border-t border-border pt-4">
                <Link
                  href={`/author/articles/${article.id}/edit`}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-4 text-sm font-medium text-foreground transition-colors hover:border-border-strong"
                >
                  {authorHome.edit}
                </Link>
                <button
                  type="button"
                  onClick={() => void handleDelete(article.id)}
                  disabled={deletingId === article.id}
                  aria-busy={deletingId === article.id}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-4 text-sm font-medium text-error transition-colors hover:border-error disabled:cursor-wait disabled:opacity-60"
                >
                  {deletingId === article.id ? authorHome.deleting : authorHome.delete}
                </button>
                {deleteErrorId === article.id && (
                  <p role="alert" className="text-xs text-error">
                    {authorHome.deleteError}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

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
