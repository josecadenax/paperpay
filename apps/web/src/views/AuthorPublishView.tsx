'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DEFAULT_PAPER_PRICE_USDC, type CreateArticleRequest } from '@paperpay/shared'
import { COPY } from '@/lib/copy'
import { ArticleFields, splitList, type ArticleFieldValues } from '@/components/ArticleFields'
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

const emptyValues: ArticleFieldValues = {
  title: '',
  authors: '',
  abstract: '',
  publisher: '',
  discipline: '',
  doi: '',
  previewSnippet: '',
  references: '',
  price: DEFAULT_PAPER_PRICE_USDC.toFixed(2),
}

export function AuthorPublishView() {
  const { authorPublish } = COPY
  const router = useRouter()
  const [session, setSession] = useState<AuthorSession | null>(null)

  const [values, setValues] = useState<ArticleFieldValues>(emptyValues)
  const [file, setFile] = useState<File | null>(null)

  const [status, setStatus] = useState<Status>('idle')
  const [errorKey, setErrorKey] = useState<ErrorKey>('network')
  // Mensaje puntual del servidor (p. ej. "Falta el título"), cuando lo hay.
  const [errorDetail, setErrorDetail] = useState<string>('')
  // Si los metadatos ya se guardaron pero falló el PDF, se reintenta solo la subida.
  const savedArticleId = useRef<string | null>(null)

  function setField<K extends keyof ArticleFieldValues>(field: K, value: string) {
    setValues((prev) => ({ ...prev, [field]: value }))
  }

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
        title: values.title.trim(),
        authors: splitList(values.authors, ','),
        abstract: values.abstract.trim(),
        publisher: values.publisher.trim(),
        previewSnippet: values.previewSnippet.trim(),
        references: splitList(values.references, '\n'),
        ...(values.discipline.trim() ? { discipline: values.discipline.trim() } : {}),
        ...(values.doi.trim() ? { doi: values.doi.trim() } : {}),
        ...(values.price.trim() ? { priceUsdc: Number(values.price) } : {}),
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
  if (!values.title.trim()) missing.push(authorPublish.required.title)
  if (splitList(values.authors, ',').length === 0) missing.push(authorPublish.required.authors)
  if (!values.abstract.trim()) missing.push(authorPublish.required.abstract)
  if (!values.publisher.trim()) missing.push(authorPublish.required.publisher)
  if (!values.previewSnippet.trim()) missing.push(authorPublish.required.previewSnippet)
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
        <ArticleFields values={values} onChange={setField} />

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
