import type {
  AuthorArticle,
  AuthorArticlesResponse,
  AuthorEarnings,
  AuthorSalesPage,
  CreateArticleRequest,
  UpdateArticleRequest,
} from '@paperpay/shared'

// Vacío = mismo dominio: next.config reenvía /api/* al backend (igual que authorAuth.ts).
const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '')

/*
 * La subida del PDF puede ir a un origen distinto. El rewrite de Vercel limita el
 * cuerpo a 4.5 MB en Functions; si eso corta un PDF grande en producción, se apunta
 * NEXT_PUBLIC_API_DIRECT_URL al origen de la API (el CORS ya permite PUT) y el PDF
 * viaja directo, sin pasar por el rewrite. Ausente: mismo camino que las demás llamadas.
 */
const UPLOAD_BASE = (process.env.NEXT_PUBLIC_API_DIRECT_URL ?? API_BASE).replace(/\/$/, '')

/** Tope del PDF: coincide con el `limit` de `express.raw` en la API. */
export const PDF_MAX_BYTES = 15 * 1024 * 1024

/** Qué salió mal al publicar, para que la vista elija el texto y la acción. */
export type AuthorArticleErrorKind =
  | 'session' // el token caducó o no vale: hay que volver a entrar
  | 'validation' // la API rechazó los metadatos
  | 'notPdf' // el archivo no es un PDF
  | 'tooLarge' // el PDF pasa del tope
  | 'network' // no se pudo contactar la API

export class AuthorArticleError extends Error {
  constructor(
    public readonly kind: AuthorArticleErrorKind,
    detail?: string,
  ) {
    super(detail ?? kind)
  }
}

function authHeaders(token: string): HeadersInit {
  return { authorization: `Bearer ${token}` }
}

/** Traduce un fallo de red (fetch que ni siquiera respondió) a un error tipado. */
function asNetworkError(err: unknown): AuthorArticleError {
  if (err instanceof AuthorArticleError) return err
  return new AuthorArticleError('network', err instanceof Error ? err.message : undefined)
}

/** Paso 1: publica los metadatos del artículo (sin PDF todavía). */
export async function publishArticleMetadata(
  token: string,
  body: CreateArticleRequest,
): Promise<AuthorArticle> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api/authors/articles`, {
      method: 'POST',
      headers: { ...authHeaders(token), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
  } catch (err) {
    throw asNetworkError(err)
  }

  if (res.ok) return (await res.json()) as AuthorArticle
  if (res.status === 401) throw new AuthorArticleError('session')
  // Solo un rechazo del cuerpo (400/413) es culpa del formulario; un 5xx es del servidor.
  // En el 400 se adjunta el mensaje del servidor (dice qué campo falta) para mostrarlo.
  if (res.status === 400 || res.status === 413) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new AuthorArticleError('validation', body?.message)
  }
  throw new AuthorArticleError('network', `metadata → ${res.status}`)
}

/** Paso 2: sube el PDF del artículo ya creado. Devuelve el artículo con `hasPdf`. */
export async function uploadArticlePdf(
  token: string,
  articleId: string,
  file: File,
): Promise<AuthorArticle> {
  if (file.type !== 'application/pdf') throw new AuthorArticleError('notPdf')
  if (file.size > PDF_MAX_BYTES) throw new AuthorArticleError('tooLarge')

  const query = new URLSearchParams({ filename: file.name }).toString()
  let res: Response
  try {
    res = await fetch(`${UPLOAD_BASE}/api/authors/articles/${articleId}/pdf?${query}`, {
      method: 'PUT',
      headers: { ...authHeaders(token), 'content-type': 'application/pdf' },
      body: file,
      signal: AbortSignal.timeout(60_000),
    })
  } catch (err) {
    throw asNetworkError(err)
  }

  if (res.ok) return (await res.json()) as AuthorArticle
  if (res.status === 401) throw new AuthorArticleError('session')
  if (res.status === 413) throw new AuthorArticleError('tooLarge')
  if (res.status === 400) throw new AuthorArticleError('notPdf')
  throw new AuthorArticleError('network', `pdf → ${res.status}`)
}

/** Edita los metadatos de un artículo propio (sin tocar el PDF). */
export async function updateArticleMetadata(
  token: string,
  articleId: string,
  body: UpdateArticleRequest,
): Promise<AuthorArticle> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api/authors/articles/${articleId}`, {
      method: 'PATCH',
      headers: { ...authHeaders(token), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
  } catch (err) {
    throw asNetworkError(err)
  }

  if (res.ok) return (await res.json()) as AuthorArticle
  if (res.status === 401) throw new AuthorArticleError('session')
  if (res.status === 400 || res.status === 413) {
    const payload = (await res.json().catch(() => null)) as { message?: string } | null
    throw new AuthorArticleError('validation', payload?.message)
  }
  throw new AuthorArticleError('network', `update → ${res.status}`)
}

/** Borra un artículo propio. */
export async function deleteArticle(token: string, articleId: string): Promise<void> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api/authors/articles/${articleId}`, {
      method: 'DELETE',
      headers: authHeaders(token),
      signal: AbortSignal.timeout(20_000),
    })
  } catch (err) {
    throw asNetworkError(err)
  }

  if (res.ok) return
  if (res.status === 401) throw new AuthorArticleError('session')
  throw new AuthorArticleError('network', `delete → ${res.status}`)
}

/** Lista los artículos del autor con sesión, del más reciente al más antiguo. */
export async function listMyArticles(token: string): Promise<AuthorArticle[]> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api/authors/articles`, {
      headers: authHeaders(token),
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err) {
    throw asNetworkError(err)
  }

  if (res.status === 401) throw new AuthorArticleError('session')
  if (!res.ok) throw new AuthorArticleError('network', `list → ${res.status}`)
  const data = (await res.json()) as AuthorArticlesResponse
  return data.articles
}

/** Ganancias del autor con sesión: totales, por artículo y últimas ventas (#92). */
export async function getMyEarnings(token: string): Promise<AuthorEarnings> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api/authors/earnings`, {
      headers: authHeaders(token),
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err) {
    throw asNetworkError(err)
  }

  if (res.status === 401) throw new AuthorArticleError('session')
  if (!res.ok) throw new AuthorArticleError('network', `earnings → ${res.status}`)
  return (await res.json()) as AuthorEarnings
}

/**
 * Una página del historial de ventas del autor, la más reciente primero (#95).
 * `total` dice cuántas hay en total, para saber si quedan más páginas (el "ver más"
 * del panel y la descarga recorren las páginas con `offset`).
 */
export async function getMySalesPage(
  token: string,
  limit: number,
  offset: number,
): Promise<AuthorSalesPage> {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) }).toString()
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api/authors/earnings/sales?${query}`, {
      headers: authHeaders(token),
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err) {
    throw asNetworkError(err)
  }

  if (res.status === 401) throw new AuthorArticleError('session')
  if (!res.ok) throw new AuthorArticleError('network', `sales → ${res.status}`)
  return (await res.json()) as AuthorSalesPage
}
