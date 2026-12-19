import { PAPER_PRICE_MAX_USDC, PAPER_PRICE_MIN_USDC } from '@paperpay/shared'
import { COPY } from '@/lib/copy'

// Valores de los campos de metadatos como texto (lo que viven los inputs).
// Las listas (autores, referencias) van como texto y se separan al enviar.
export interface ArticleFieldValues {
  title: string
  authors: string
  abstract: string
  publisher: string
  discipline: string
  doi: string
  previewSnippet: string
  references: string
  price: string
}

const labelClass = 'mb-1.5 block text-sm font-medium text-foreground'
const hintClass = 'mb-1.5 text-xs text-muted-foreground'
const fieldClass =
  'min-h-[48px] w-full rounded-xl border-[1.5px] border-border bg-card px-4 py-3 text-sm text-foreground transition-colors outline-none focus:border-primary'

interface Props {
  values: ArticleFieldValues
  onChange: <K extends keyof ArticleFieldValues>(field: K, value: string) => void
}

/** Campos de metadatos del artículo, compartidos entre publicar y editar. */
export function ArticleFields({ values, onChange }: Props) {
  const { fields } = COPY.authorPublish

  return (
    <>
      <div>
        <label htmlFor="title" className={labelClass}>{fields.title}</label>
        <input
          id="title"
          value={values.title}
          onChange={(e) => onChange('title', e.target.value)}
          required
          maxLength={300}
          placeholder={fields.titlePlaceholder}
          className={fieldClass}
        />
      </div>

      <div>
        <label htmlFor="authors" className={labelClass}>{fields.authors}</label>
        <p className={hintClass}>{fields.authorsHint}</p>
        <input
          id="authors"
          value={values.authors}
          onChange={(e) => onChange('authors', e.target.value)}
          required
          placeholder={fields.authorsPlaceholder}
          className={fieldClass}
        />
      </div>

      <div>
        <label htmlFor="abstract" className={labelClass}>{fields.abstract}</label>
        <textarea
          id="abstract"
          value={values.abstract}
          onChange={(e) => onChange('abstract', e.target.value)}
          required
          maxLength={5000}
          rows={4}
          placeholder={fields.abstractPlaceholder}
          className={`${fieldClass} resize-y`}
        />
      </div>

      <div>
        <label htmlFor="publisher" className={labelClass}>{fields.publisher}</label>
        <input
          id="publisher"
          value={values.publisher}
          onChange={(e) => onChange('publisher', e.target.value)}
          required
          maxLength={200}
          placeholder={fields.publisherPlaceholder}
          className={fieldClass}
        />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="discipline" className={labelClass}>{fields.discipline}</label>
          <input
            id="discipline"
            value={values.discipline}
            onChange={(e) => onChange('discipline', e.target.value)}
            maxLength={120}
            placeholder={fields.disciplinePlaceholder}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="doi" className={labelClass}>{fields.doi}</label>
          <input
            id="doi"
            value={values.doi}
            onChange={(e) => onChange('doi', e.target.value)}
            maxLength={200}
            placeholder={fields.doiPlaceholder}
            className={fieldClass}
          />
        </div>
      </div>

      <div>
        <label htmlFor="previewSnippet" className={labelClass}>{fields.previewSnippet}</label>
        <p className={hintClass}>{fields.previewSnippetHint}</p>
        <textarea
          id="previewSnippet"
          value={values.previewSnippet}
          onChange={(e) => onChange('previewSnippet', e.target.value)}
          required
          maxLength={2000}
          rows={3}
          placeholder={fields.previewSnippetPlaceholder}
          className={`${fieldClass} resize-y`}
        />
      </div>

      <div>
        <label htmlFor="references" className={labelClass}>{fields.references}</label>
        <p className={hintClass}>{fields.referencesHint}</p>
        <textarea
          id="references"
          value={values.references}
          onChange={(e) => onChange('references', e.target.value)}
          rows={3}
          className={`${fieldClass} resize-y`}
        />
      </div>

      <div>
        <label htmlFor="price" className={labelClass}>{fields.price}</label>
        <p className={hintClass}>{fields.priceHint}</p>
        <input
          id="price"
          type="number"
          inputMode="decimal"
          min={PAPER_PRICE_MIN_USDC}
          max={PAPER_PRICE_MAX_USDC}
          step={0.05}
          value={values.price}
          onChange={(e) => onChange('price', e.target.value)}
          className={`${fieldClass} font-mono`}
        />
      </div>
    </>
  )
}

/** Separa una lista escrita a mano, descartando lo vacío. */
export function splitList(raw: string, separator: ',' | '\n'): string[] {
  return raw
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean)
}
