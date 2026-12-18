'use client'

import { useEffect, useState } from 'react'
import { COPY } from '@/lib/copy'
import { fetchPaperPdf } from '@/services/paperPdf'

interface Props {
  paperId: string
  pdfPath: string
}

type PdfState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; url: string; filename: string }

// Vive dentro de `.prose-paper`: los `!` anulan sus márgenes de h2/p.
// Contenido de un artículo que su autor subió en PDF: se descarga con el token del
// pago y se ofrece para abrir en otra pestaña o guardar.
export function PdfContent({ paperId, pdfPath }: Props) {
  const [state, setState] = useState<PdfState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let url: string | null = null
    let cancelled = false
    setState({ status: 'loading' })
    fetchPaperPdf(paperId, pdfPath)
      .then(({ blob, filename }) => {
        if (cancelled) return
        url = URL.createObjectURL(blob)
        setState({ status: 'ready', url, filename })
      })
      .catch(() => !cancelled && setState({ status: 'error' }))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [paperId, pdfPath, attempt])

  const buttonBase = 'flex min-h-12 w-full items-center justify-center rounded-xl px-5 text-sm font-semibold transition-colors sm:w-auto'

  return (
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-6" aria-busy={state.status === 'loading'}>
      <h2 className="!mt-0 !mb-1 font-display text-lg font-semibold text-foreground">{COPY.paper.pdf.title}</h2>
      <p className="!mb-5 text-sm text-muted-foreground">{COPY.paper.pdf.description}</p>

      {state.status === 'loading' && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="h-12 w-full animate-pulse rounded-xl bg-muted sm:w-40" />
          <div className="h-12 w-full animate-pulse rounded-xl bg-muted sm:w-40" />
          <span className="sr-only">{COPY.paper.pdf.loading}</span>
        </div>
      )}

      {state.status === 'error' && (
        <div role="alert" className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <p className="!mb-0 text-sm text-error">{COPY.paper.pdf.error}</p>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className={`${buttonBase} border border-border bg-background text-foreground hover:bg-muted`}
          >
            {COPY.paper.retry}
          </button>
        </div>
      )}

      {state.status === 'ready' && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <a
            href={state.url}
            target="_blank"
            rel="noopener"
            className={`${buttonBase} bg-primary text-primary-foreground hover:bg-primary-hover`}
          >
            {COPY.paper.pdf.open}
          </a>
          <a
            href={state.url}
            download={state.filename}
            className={`${buttonBase} border border-border bg-background text-foreground hover:bg-muted`}
          >
            {COPY.paper.pdf.download}
          </a>
        </div>
      )}
    </section>
  )
}
