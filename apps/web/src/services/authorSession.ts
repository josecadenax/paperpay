import type { AuthorSessionResponse } from '@paperpay/shared'

/*
 * Sesión del autor en el navegador (E5, #77). Guarda el token (JWT con audiencia
 * "author") y los datos de la wallet para sobrevivir a la navegación entre páginas.
 * No reemplaza la verificación del servidor: solo recuerda la sesión abierta.
 */
const SESSION_KEY = 'paperpay:authorSession'

export type AuthorSession = AuthorSessionResponse

export function saveAuthorSession(session: AuthorSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // Sin almacenamiento (modo privado): la sesión no persiste entre páginas, pero sirve en esta.
  }
}

export function readAuthorSession(): AuthorSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const session = JSON.parse(raw) as AuthorSession
    return session.token && session.wallet ? session : null
  } catch {
    return null
  }
}

export function clearAuthorSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    // sin almacenamiento: nada que limpiar
  }
}
