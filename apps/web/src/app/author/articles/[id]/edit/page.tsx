import type { Metadata } from 'next'
import { AuthorEditView } from '@/views/AuthorEditView'

export const metadata: Metadata = { title: 'Editar artículo · PaperPay' }

export default async function AuthorEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <AuthorEditView articleId={id} />
}
