import { readAccess } from './accessStore'

// Vacío = mismo dominio: next.config.ts reenvía /api/* al backend (API_PROXY_TARGET).
const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '')

export interface PaperPdfFile {
  blob: Blob
  filename: string
}

/**
 * Descarga el PDF de un artículo pagado. El token de acceso va en la cabecera
 * `Authorization`, nunca en la URL; por eso no basta con un enlace directo y el
 * PDF se baja como Blob.
 */
export async function fetchPaperPdf(paperId: string, pdfPath: string): Promise<PaperPdfFile> {
  const access = readAccess(paperId)
  if (!access) throw new Error('NO_ACCESS')

  const res = await fetch(`${API_URL}${pdfPath}`, {
    headers: { Authorization: `Bearer ${access.accessToken}` },
    signal: AbortSignal.timeout(60_000),
  })
  if (!res.ok) throw new Error(`PDF_${res.status}`)

  const disposition = res.headers.get('content-disposition') ?? ''
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `${paperId}.pdf`
  return { blob: await res.blob(), filename }
}
