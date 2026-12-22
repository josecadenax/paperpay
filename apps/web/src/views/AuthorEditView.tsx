'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { AuthorArticle, UpdateArticleRequest } from '@paperpay/shared'
import { COPY } from '@/lib/copy'
import { ArticleFields, splitList, type ArticleFieldValues } from '@/components/ArticleFields'
import { clearAuthorSession, readAuthorSession, type AuthorSession } from '@/services/authorSession'
import {
  AuthorArticleError,
  type AuthorArticleErrorKind,
  listMyArticles,
  updateArticleMetadata,
} from '@/services/authorArticles'

type Status = 'loading' | 'ready' | 'notFound' | 'saving' | 'error'

const cardClass = 'rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]'

/** Pasa un artículo del catálogo a los valores de texto que viven los campos. */
function toFieldValues(article: AuthorArticle): ArticleFieldValues {
  return {
    title: article.title,
    authors: article.authors.join(', '),
    abstract: article.abstract,
    publisher: article.publisher,
    discipline: article.discipline ?? '',
    doi: article.doi ?? '',
    previewSnippet: article.previewSnippet,
    references: article.references.join('\n'),
    price: article.priceUsdc.toFixed(2),
  }
}

/** Edición de un artículo propio (E1/E4). Solo metadatos; el PDF va por el panel. */
export function AuthorEditView({ articleId }: { articleId: string }) {
  const { authorEdit, authorPublish } = COPY
  const router = useRouter()
  const [session, setSession] = useState<AuthorSession | null>(null)
  const [values, setValues] = useState<ArticleFieldValues | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [errorKey, setErrorKey] = useState<AuthorArticleErrorKind>('network')
  const [errorDetail, setErrorDetail] = useState('')

  function setField<K extends keyof ArticleFieldValues>(field: K, value: string) {
    setValues((prev) => (prev ? { ...prev, [field]: value } : prev))
  }

  const bounceToLogin = useCallback(() => {
    clearAuthorSession()
    router.replace('/author/login')
  }, [router])

  const loadArticle = useCallback(
    async (token: string) => {
      setStatus('loading')
      try {
        const article = (await listMyArticles(token)).find((a) => a.id === articleId)
        if (!article) {
          setStatus('notFound')
          return
        }
        setValues(toFieldValues(article))
        setStatus('ready')
      } catch (err) {
        if (err instanceof AuthorArticleError && err.kind === 'session') {
          bounceToLogin()
          return
        }
        setErrorKey('network')
        setStatus('error')
      }
    },
    [articleId, bounceToLogin],
  )

  useEffect(() => {
    const saved = readAuthorSession()
    if (!saved) {
      router.replace('/author/login')
      return
    }
    setSession(saved)
    void loadArticle(saved.token)
  }, [router, loadArticle])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!session || !values || status === 'saving') return

    setStatus('saving')
    setErrorDetail('')
    // Se envían todos los metadatos; disciplina y DOI en blanco los borran en la API.
    const body: UpdateArticleRequest = {
      title: values.title.trim(),
      authors: splitList(values.authors, ','),
      abstract: values.abstract.trim(),
      publisher: values.publisher.trim(),
      previewSnippet: values.previewSnippet.trim(),
      references: splitList(values.references, '\n'),
      discipline: values.discipline.trim(),
      doi: values.doi.trim(),
      ...(values.price.trim() ? { priceUsdc: Number(values.price) } : {}),
    }

    try {
      await updateArticleMetadata(session.token, articleId, body)
      router.push('/author')
    } catch (err) {
      if (err instanceof AuthorArticleError && err.kind === 'session') {
        bounceToLogin()
        return
      }
      const detail = err instanceof AuthorArticleError && err.message !== err.kind ? err.message : ''
      setErrorDetail(detail)
      setErrorKey(err instanceof AuthorArticleError ? err.kind : 'network')
      setStatus('error')
    }
  }

  // La carga falló antes de tener datos: se ofrece reintentar en vez de quedarse en "Cargando…".
  if (status === 'error' && !values) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 sm:px-6">
        <div className={`${cardClass} p-6 text-center`} role="alert">
          <h1 className="mb-2 font-display text-2xl font-semibold text-foreground">{authorEdit.loadErrorTitle}</h1>
          <p className="mb-6 text-sm text-muted-foreground">{authorEdit.loadErrorBody}</p>
          <button
            type="button"
            onClick={() => session && void loadArticle(session.token)}
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
          >
            {authorEdit.retry}
          </button>
          <Link href="/author" className="mt-4 inline-block text-sm text-muted-foreground hover:text-foreground">
            {authorEdit.back}
          </Link>
        </div>
      </main>
    )
  }

  if (status === 'loading' || !values) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6" aria-busy="true">
        <p className="text-sm text-muted-foreground">{authorEdit.loadingLabel}</p>
      </main>
    )
  }

  if (status === 'notFound') {
    return (
      <main className="mx-auto max-w-md px-4 py-16 sm:px-6">
        <div className={`${cardClass} p-6 text-center`}>
          <h1 className="mb-2 font-display text-2xl font-semibold text-foreground">{authorEdit.notFoundTitle}</h1>
          <p className="mb-6 text-sm text-muted-foreground">{authorEdit.notFoundBody}</p>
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

  const saving = status === 'saving'
  const error = authorPublish.errors[errorKey]

  // Obligatorios: el botón se bloquea si falta alguno (el PDF no se edita aquí).
  const missing: string[] = []
  if (!values.title.trim()) missing.push(authorPublish.required.title)
  if (splitList(values.authors, ',').length === 0) missing.push(authorPublish.required.authors)
  if (!values.abstract.trim()) missing.push(authorPublish.required.abstract)
  if (!values.publisher.trim()) missing.push(authorPublish.required.publisher)
  if (!values.previewSnippet.trim()) missing.push(authorPublish.required.previewSnippet)
  const isComplete = missing.length === 0

  return (
    <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <Link href="/author" className="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {authorEdit.back}
      </Link>
      <h1 className="mb-1 font-display text-3xl font-semibold text-foreground">{authorEdit.title}</h1>
      <p className="mb-8 text-sm text-muted-foreground">{authorEdit.subtitle}</p>

      <form onSubmit={handleSubmit} className={`${cardClass} flex flex-col gap-5 p-6`} noValidate>
        <ArticleFields values={values} onChange={setField} />

        {status === 'error' && (
          <div className="rounded-xl border border-[#FECACA] bg-error-bg px-4 py-3" role="alert">
            <p className="mb-0.5 text-sm font-semibold text-[#B91C1C]">{error.title}</p>
            <p className="text-xs leading-relaxed text-[#B91C1C]">{errorDetail || error.description}</p>
          </div>
        )}

        {!isComplete && !saving && (
          <p className="text-xs text-muted-foreground">
            {authorEdit.requiredHint} {missing.join(', ')}.
          </p>
        )}

        <button
          type="submit"
          disabled={saving || !isComplete}
          aria-busy={saving}
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? authorEdit.saving : authorEdit.save}
        </button>
      </form>
    </main>
  )
}
