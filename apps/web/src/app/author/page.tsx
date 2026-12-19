import type { Metadata } from 'next'
import { AuthorHomeView } from '@/views/AuthorHomeView'

export const metadata: Metadata = { title: 'Panel de autor · PaperPay' }

export default function AuthorHomePage() {
  return <AuthorHomeView />
}
