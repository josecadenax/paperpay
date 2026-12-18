import type { Metadata } from 'next'
import { AuthorPublishView } from '@/views/AuthorPublishView'

export const metadata: Metadata = { title: 'Publicar artículo · PaperPay' }

export default function AuthorPublishPage() {
  return <AuthorPublishView />
}
