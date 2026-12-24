'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type {
  AuthorArticle,
  AuthorArticleEarnings,
  AuthorEarnings,
  AuthorSaleDetail,
} from '@paperpay/shared'
import { COPY } from '@/lib/copy'
import { explorerTxUrl, formatShortDateTime, formatStroopsUsdc, shortHash } from '@/lib/format'
import { buildSalesCsv } from '@/lib/salesCsv'
import { clearAuthorSession, readAuthorSession, type AuthorSession } from '@/services/authorSession'
import {
  AuthorArticleError,
  deleteArticle,
  getMyEarnings,
  getMySalesPage,
  listMyArticles,
  uploadArticlePdf,
} from '@/services/authorArticles'

const cardClass = 'rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]'

// Cuántas ventas trae cada «ver más»; la descarga recorre en páginas más grandes.
const SALES_PAGE_SIZE = 10
const CSV_PAGE_SIZE = 200

type ListState = 'loading' | 'ready' | 'error'
type SalesState = 'loading' | 'ready' | 'error'

/** Junta páginas de ventas quitando repetidos por hash (el offset puede repetir el borde). */
function mergeSalesByHash(current: AuthorSaleDetail[], next: AuthorSaleDetail[]): AuthorSaleDetail[] {
  const seen = new Set(current.map((sale) => sale.txHash))
  return [...current, ...next.filter((sale) => !seen.has(sale.txHash))]
}

/** Cómo se cobró, para la columna «método» del CSV. */
function methodLabel(method: AuthorSaleDetail['method']): string {
  return method === 'pollar' ? COPY.authorHome.earnings.methodPollar : COPY.authorHome.earnings.methodX402
}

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
  // Ganancias (#92): best-effort, no bloquean la lista si fallan.
  const [earnings, setEarnings] = useState<AuthorEarnings | null>(null)
  // Historial de ventas paginado (#95): alimenta «Últimas ventas», el «ver más» y el CSV.
  const [sales, setSales] = useState<AuthorSaleDetail[]>([])
  const [salesTotal, setSalesTotal] = useState(0)
  const [salesState, setSalesState] = useState<SalesState>('loading')
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState(false)
  const [csvWorking, setCsvWorking] = useState(false)
  const [csvError, setCsvError] = useState(false)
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

  // Las ganancias son secundarias: si fallan (fuera de un token caducado) se
  // deja la lista intacta y solo no se muestra el bloque de ingresos.
  const loadEarnings = useCallback(
    async (token: string) => {
      try {
        setEarnings(await getMyEarnings(token))
      } catch (err) {
        if (err instanceof AuthorArticleError && err.kind === 'session') {
          clearAuthorSession()
          router.replace('/author/login')
          return
        }
        setEarnings(null)
      }
    },
    [router],
  )

  // Primera página del historial de ventas. También secundaria: si falla, el panel sigue.
  const loadSales = useCallback(
    async (token: string) => {
      setSalesState('loading')
      setLoadMoreError(false)
      try {
        const page = await getMySalesPage(token, SALES_PAGE_SIZE, 0)
        setSales(page.sales)
        setSalesTotal(page.total)
        setSalesState('ready')
      } catch (err) {
        if (err instanceof AuthorArticleError && err.kind === 'session') {
          clearAuthorSession()
          router.replace('/author/login')
          return
        }
        setSalesState('error')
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
    void loadEarnings(saved.token)
    void loadSales(saved.token)
  }, [router, loadArticles, loadEarnings, loadSales])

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
      void loadEarnings(session.token)
      void loadSales(session.token)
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
      void loadEarnings(session.token)
      void loadSales(session.token)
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

  // Trae la siguiente página y la agrega, sin repetir ventas que ya estén en la lista.
  async function handleLoadMore() {
    if (!session || loadingMore) return
    setLoadingMore(true)
    setLoadMoreError(false)
    try {
      const page = await getMySalesPage(session.token, SALES_PAGE_SIZE, sales.length)
      setSalesTotal(page.total)
      setSales((current) => mergeSalesByHash(current, page.sales))
    } catch (err) {
      if (err instanceof AuthorArticleError && err.kind === 'session') {
        clearAuthorSession()
        router.replace('/author/login')
        return
      }
      setLoadMoreError(true)
    } finally {
      setLoadingMore(false)
    }
  }

  // Recorre todas las páginas y baja el historial completo como CSV (montos exactos).
  async function handleDownloadCsv() {
    if (!session || csvWorking) return
    setCsvWorking(true)
    setCsvError(false)
    try {
      let all: AuthorSaleDetail[] = []
      let total = Infinity
      // Recorre de a páginas grandes hasta juntar todas; dedup por hash cubre el borde del offset.
      while (all.length < total) {
        const page = await getMySalesPage(session.token, CSV_PAGE_SIZE, all.length)
        total = page.total
        if (page.sales.length === 0) break
        const merged = mergeSalesByHash(all, page.sales)
        // Si una página no aportó ninguna venta nueva, no hay más que traer: corta.
        if (merged.length === all.length) break
        all = merged
      }
      const csv = buildSalesCsv(all, methodLabel)
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `paperpay-ventas-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      if (err instanceof AuthorArticleError && err.kind === 'session') {
        clearAuthorSession()
        router.replace('/author/login')
        return
      }
      setCsvError(true)
    } finally {
      setCsvWorking(false)
    }
  }

  if (!session) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6" aria-busy="true">
        <p className="text-sm text-muted-foreground">{authorHome.loading}</p>
      </main>
    )
  }

  const earn = COPY.authorHome.earnings
  const byArticleEarnings = new Map<string, AuthorArticleEarnings>(
    (earnings?.byArticle ?? []).map((row) => [row.articleId, row]),
  )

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

      {earnings && earnings.totals.sales > 0 && (
        <div className={`${cardClass} mb-6 p-6`}>
          <h2 className="mb-4 font-display text-base font-semibold text-foreground">{earn.summaryTitle}</h2>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <p className="text-xs text-muted-foreground">{earn.sales}</p>
              <p className="mt-1 font-mono text-xl font-semibold text-foreground">{earnings.totals.sales}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{earn.gross}</p>
              <p className="mt-1 font-mono text-xl font-semibold text-foreground">
                {formatStroopsUsdc(earnings.totals.grossStroops)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{earn.net}</p>
              <p className="mt-1 font-mono text-xl font-semibold text-success-strong">
                {formatStroopsUsdc(earnings.totals.netStroops)}
              </p>
            </div>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">{earn.netHint}</p>
        </div>
      )}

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
          {articles.map((article) => {
            const ae = byArticleEarnings.get(article.id)
            return (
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
              {earnings &&
                (ae && ae.sales > 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {earn.sales}: <span className="font-mono text-foreground">{ae.sales}</span> · {earn.gross}:{' '}
                    <span className="font-mono text-foreground">{formatStroopsUsdc(ae.grossStroops)}</span> ·{' '}
                    {earn.net}:{' '}
                    <span className="font-mono text-success-strong">{formatStroopsUsdc(ae.netStroops)}</span>
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">{earn.perArticleZero}</p>
                ))}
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
            )
          })}
        </ul>
      )}

      {(salesState !== 'ready' || salesTotal > 0) && (
        <div className={`${cardClass} mb-8 p-6`}>
          <div className="mb-4 flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-foreground">{earn.recentTitle}</h2>
            {salesTotal > 0 && (
              <button
                type="button"
                onClick={() => void handleDownloadCsv()}
                disabled={csvWorking}
                aria-busy={csvWorking}
                className="inline-flex min-h-[44px] flex-shrink-0 items-center rounded-xl border border-border px-4 text-sm font-medium text-foreground transition-colors hover:border-border-strong disabled:cursor-wait disabled:opacity-60"
              >
                {csvWorking ? earn.downloadingCsv : earn.downloadCsv}
              </button>
            )}
          </div>

          {salesState === 'loading' && sales.length === 0 && (
            <p className="text-sm text-muted-foreground" aria-busy="true">
              {authorHome.loading}
            </p>
          )}

          {salesState === 'error' && (
            <div role="alert">
              <p className="mb-3 text-sm text-muted-foreground">{earn.loadMoreError}</p>
              <button
                type="button"
                onClick={() => void loadSales(session.token)}
                className="min-h-[44px] rounded-xl border border-border px-5 text-sm font-medium text-foreground transition-colors hover:border-border-strong"
              >
                {authorHome.retry}
              </button>
            </div>
          )}

          {sales.length > 0 && (
            <>
              <ul className="flex flex-col divide-y divide-border">
                {sales.map((sale) => (
                  <li
                    key={sale.txHash}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm text-foreground">{sale.title}</p>
                      <p className="text-xs text-muted-foreground">{formatShortDateTime(sale.createdAt)}</p>
                    </div>
                    <div className="flex flex-shrink-0 flex-col items-end">
                      <span className="font-mono text-sm text-success-strong">
                        {formatStroopsUsdc(sale.netStroops)}
                      </span>
                      <a
                        href={explorerTxUrl(sale.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-xs text-muted-foreground underline hover:text-foreground"
                      >
                        {shortHash(sale.txHash)}
                      </a>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="mt-4 flex flex-col items-center gap-2">
                <p className="font-mono text-xs text-muted-foreground">
                  {sales.length} {earn.countSeparator} {salesTotal}
                </p>
                {sales.length < salesTotal && (
                  <button
                    type="button"
                    onClick={() => void handleLoadMore()}
                    disabled={loadingMore}
                    aria-busy={loadingMore}
                    className="min-h-[48px] w-full rounded-xl border border-border px-5 text-sm font-medium text-foreground transition-colors hover:border-border-strong disabled:cursor-wait disabled:opacity-60"
                  >
                    {loadingMore ? earn.loadingMore : earn.loadMore}
                  </button>
                )}
                {loadMoreError && (
                  <p role="alert" className="text-xs text-error">
                    {earn.loadMoreError}
                  </p>
                )}
                {csvError && (
                  <p role="alert" className="text-xs text-error">
                    {earn.csvError}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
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
