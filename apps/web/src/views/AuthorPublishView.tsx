'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  DEFAULT_PAPER_PRICE_USDC,
  PAPER_PRICE_MAX_USDC,
  PAPER_PRICE_MIN_USDC,
  type CreateArticleRequest,
} from '@paperpay/shared'
import { COPY } from '@/lib/copy'
import { clearAuthorSession, readAuthorSession, type AuthorSession } from '@/services/authorSession'
import {
  AuthorArticleError,
  type AuthorArticleErrorKind,
  publishArticleMetadata,
  uploadArticlePdf,
} from '@/services/authorArticles'

type Status = 'idle' | 'savingMetadata' | 'uploadingPdf' | 'success' | 'error'

// Clave de error para elegir el texto: los del servicio más uno propio de la vista.
type ErrorKey = AuthorArticleErrorKind | 'pdfPending'

const cardClass = 'rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]'
const labelClass = 'mb-1.5 block text-sm font-medium text-foreground'
const hintClass = 'mb-1.5 text-xs text-muted-foreground'
const fieldClass =
  'min-h-[48px] w-full rounded-xl border-[1.5px] border-border bg-card px-4 py-3 text-sm text-foreground transition-colors outline-none focus:border-primary'

/** Separa una lista escrita a mano, descartando lo vacío. */
function splitList(raw: string, separator: ',' | '\n'): string[] {
  return raw
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function AuthorPublishView() {
  const { authorPublish } = COPY
  const router = useRouter()
  const [session, setSession] = useState<AuthorSession | null>(null)

  const [title, setTitle] = useState('')
  const [authors, setAuthors] = useState('')
  const [abstract, setAbstract] = useState('')
  const [publisher, setPublisher] = useState('')
  const [discipline, setDiscipline] = useState('')
  const [doi, setDoi] = useState('')
  const [previewSnippet, setPreviewSnippet] = useState('')
  const [references, setReferences] = useState('')
  const [price, setPrice] = useState(DEFAULT_PAPER_PRICE_USDC.toFixed(2))
  const [file, setFile] = useState<File | null>(null)

  const [status, setStatus] = useState<Status>('idle')
  const [errorKey, setErrorKey] = useState<ErrorKey>('network')
  // Mensaje puntual del servidor (p. ej. "Falta el título"), cuando lo hay.
  const [errorDetail, setErrorDetail] = useState<string>('')
  // Si los metadatos ya se guardaron pero falló el PDF, se reintenta solo la subida.
  const savedArticleId = useRef<string | null>(null)

  useEffect(() => {
    const saved = readAuthorSession()
    if (!saved) {
      router.replace('/author/login')
      return
    }
    setSession(saved)
  }, [router])

  function failWith(err: unknown) {
    const kind: ErrorKey = err instanceof AuthorArticleError ? err.kind : 'network'
    if (kind === 'session') {
      clearAuthorSession()
      router.replace('/author/login')
      return
    }
    // El servicio adjunta el mensaje del servidor en `message`; solo se muestra si lo hay.
    const detail = err instanceof AuthorArticleError && err.message !== err.kind ? err.message : ''
    setErrorDetail(detail)
    setErrorKey(kind)
    setStatus('error')
  }

  async function runUpload(token: string, articleId: string, pdf: File) {
    setStatus('uploadingPdf')
    await uploadArticlePdf(token, articleId, pdf)
    savedArticleId.current = null
    setStatus('success')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!session || status === 'savingMetadata' || status === 'uploadingPdf') return

    setErrorDetail('')
    if (!file) {
      setErrorKey('notPdf')
      setStatus('error')
      return
    }

    try {
      // Si ya guardamos los metadatos antes, solo falta el PDF: no se crea de nuevo.
      if (savedArticleId.current) {
        await runUpload(session.token, savedArticleId.current, file)
        return
      }

      setStatus('savingMetadata')
      const body: CreateArticleRequest = {
        title: title.trim(),
        authors: splitList(authors, ','),
        abstract: abstract.trim(),
        publisher: publisher.trim(),
        previewSnippet: previewSnippet.trim(),
        references: splitList(references, '\n'),
        ...(discipline.trim() ? { discipline: discipline.trim() } : {}),
        ...(doi.trim() ? { doi: doi.trim() } : {}),
        ...(price.trim() ? { priceUsdc: Number(price) } : {}),
      }
      const article = await publishArticleMetadata(session.token, body)
      savedArticleId.current = article.id

      try {
        await runUpload(session.token, article.id, file)
      } catch (uploadErr) {
        // Los metadatos quedaron; se avisa que solo falta el PDF y se deja reintentar.
        if (uploadErr instanceof AuthorArticleError && uploadErr.kind === 'session') {
          failWith(uploadErr)
          return
        }
        setErrorKey('pdfPending')
        setStatus('error')
      }
    } catch (err) {
      failWith(err)
    }
  }

  if (!session) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6" aria-busy="true">
        <p className="text-sm text-muted-foreground">{COPY.authorHome.loading}</p>
      </main>
    )
  }

  if (status === 'success') {
    return (
      <main className="mx-auto max-w-md px-4 py-16 sm:px-6">
        <div className={`${cardClass} p-6 text-center`}>
          <h1 className="mb-2 font-display text-2xl font-semibold text-foreground">{authorPublish.successTitle}</h1>
          <p className="mb-6 text-sm text-muted-foreground">{authorPublish.successBody}</p>
          <Link
            href="/author"
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
          >
            {authorPublish.goToPanel}
          </Link>
        </div>
      </main>
    )
  }

  const busy = status === 'savingMetadata' || status === 'uploadingPdf'
  const busyLabel = status === 'uploadingPdf' ? authorPublish.uploadingPdf : authorPublish.submittingMetadata
  const error = authorPublish.errors[errorKey]
  const submitLabel = savedArticleId.current ? authorPublish.retryUpload : authorPublish.submit

  // Campos obligatorios que faltan: el botón no se habilita hasta que no quede ninguno.
  const missing: string[] = []
  if (!title.trim()) missing.push(authorPublish.required.title)
  if (splitList(authors, ',').length === 0) missing.push(authorPublish.required.authors)
  if (!abstract.trim()) missing.push(authorPublish.required.abstract)
  if (!publisher.trim()) missing.push(authorPublish.required.publisher)
  if (!previewSnippet.trim()) missing.push(authorPublish.required.previewSnippet)
  if (!file) missing.push(authorPublish.required.pdf)
  const isComplete = missing.length === 0

  return (
    <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <Link href="/author" className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {authorPublish.back}
      </Link>
      <h1 className="mb-1 font-display text-3xl font-semibold text-foreground">{authorPublish.title}</h1>
      <p className="mb-2 text-sm text-muted-foreground">{authorPublish.subtitle}</p>
      <p className="mb-8 text-xs text-muted-foreground">{authorPublish.requiredLegend}</p>

      <form onSubmit={handleSubmit} className={`${cardClass} flex flex-col gap-5 p-6`} noValidate>
        <div>
          <label htmlFor="title" className={labelClass}>{authorPublish.fields.title}</label>
          <input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={300}
            placeholder={authorPublish.fields.titlePlaceholder}
            className={fieldClass}
          />
        </div>

        <div>
          <label htmlFor="authors" className={labelClass}>{authorPublish.fields.authors}</label>
          <p className={hintClass}>{authorPublish.fields.authorsHint}</p>
          <input
            id="authors"
            value={authors}
            onChange={(e) => setAuthors(e.target.value)}
            required
            placeholder={authorPublish.fields.authorsPlaceholder}
            className={fieldClass}
          />
        </div>

        <div>
          <label htmlFor="abstract" className={labelClass}>{authorPublish.fields.abstract}</label>
          <textarea
            id="abstract"
            value={abstract}
            onChange={(e) => setAbstract(e.target.value)}
            required
            maxLength={5000}
            rows={4}
            placeholder={authorPublish.fields.abstractPlaceholder}
            className={`${fieldClass} resize-y`}
          />
        </div>

        <div>
          <label htmlFor="publisher" className={labelClass}>{authorPublish.fields.publisher}</label>
          <input
            id="publisher"
            value={publisher}
            onChange={(e) => setPublisher(e.target.value)}
            required
            maxLength={200}
            placeholder={authorPublish.fields.publisherPlaceholder}
            className={fieldClass}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="discipline" className={labelClass}>{authorPublish.fields.discipline}</label>
            <input
              id="discipline"
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              maxLength={120}
              placeholder={authorPublish.fields.disciplinePlaceholder}
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="doi" className={labelClass}>{authorPublish.fields.doi}</label>
            <input
              id="doi"
              value={doi}
              onChange={(e) => setDoi(e.target.value)}
              maxLength={200}
              placeholder={authorPublish.fields.doiPlaceholder}
              className={fieldClass}
            />
          </div>
        </div>

        <div>
          <label htmlFor="previewSnippet" className={labelClass}>{authorPublish.fields.previewSnippet}</label>
          <p className={hintClass}>{authorPublish.fields.previewSnippetHint}</p>
          <textarea
            id="previewSnippet"
            value={previewSnippet}
            onChange={(e) => setPreviewSnippet(e.target.value)}
            required
            maxLength={2000}
            rows={3}
            placeholder={authorPublish.fields.previewSnippetPlaceholder}
            className={`${fieldClass} resize-y`}
          />
        </div>

        <div>
          <label htmlFor="references" className={labelClass}>{authorPublish.fields.references}</label>
          <p className={hintClass}>{authorPublish.fields.referencesHint}</p>
          <textarea
            id="references"
            value={references}
            onChange={(e) => setReferences(e.target.value)}
            rows={3}
            className={`${fieldClass} resize-y`}
          />
        </div>

        <div>
          <label htmlFor="price" className={labelClass}>{authorPublish.fields.price}</label>
          <p className={hintClass}>{authorPublish.fields.priceHint}</p>
          <input
            id="price"
            type="number"
            inputMode="decimal"
            min={PAPER_PRICE_MIN_USDC}
            max={PAPER_PRICE_MAX_USDC}
            step={0.05}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className={`${fieldClass} font-mono`}
          />
        </div>

        <div>
          <span className={labelClass}>{authorPublish.fields.pdf}</span>
          <p className={hintClass}>{authorPublish.fields.pdfHint}</p>
          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border-[1.5px] border-dashed border-border bg-card px-4 py-3 text-sm text-muted-foreground transition-colors hover:border-primary">
            <span className="rounded-lg bg-primary-soft px-3 py-1.5 text-xs font-semibold text-primary">
              {authorPublish.fields.pdfChoose}
            </span>
            <span className="min-w-0 flex-1 truncate text-foreground">{file?.name ?? ''}</span>
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
          </label>
        </div>

        {status === 'error' && (
          <div className="rounded-xl border border-[#FECACA] bg-error-bg px-4 py-3" role="alert">
            <p className="mb-0.5 text-sm font-semibold text-[#B91C1C]">{error.title}</p>
            <p className="text-xs leading-relaxed text-[#B91C1C]">{errorDetail || error.description}</p>
          </div>
        )}

        {!isComplete && !busy && (
          <p className="text-xs text-muted-foreground">
            {authorPublish.requiredHint} {missing.join(', ')}.
          </p>
        )}

        <button
          type="submit"
          disabled={busy || !isComplete}
          aria-busy={busy}
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? busyLabel : status === 'error' ? error.action : submitLabel}
        </button>
      </form>
    </main>
  )
}
