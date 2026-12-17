import type { Metadata } from 'next'
import { AuthorLoginView } from '@/views/AuthorLoginView'

export const metadata: Metadata = { title: 'Entrar como autor · PaperPay' }

export default function AuthorLoginPage() {
  return <AuthorLoginView />
}
