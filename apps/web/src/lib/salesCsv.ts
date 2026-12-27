import type { AuthorSaleDetail } from '@paperpay/shared'
import { explorerTxUrl, stroopsToUsdcExact } from '@/lib/format'

// Encabezados sin acentos para que abran limpios en cualquier hoja de cálculo.
const HEADER = ['fecha', 'articulo', 'bruto_usdc', 'neto_usdc', 'metodo', 'hash', 'url_explorador']

/** Entrecomilla un campo si trae coma, comillas o salto de línea, y duplica las comillas. */
function csvField(value: string): string {
  return /["\n\r,]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/**
 * Arma el CSV del historial de ventas. Los montos van con la precisión exacta de la
 * red (desde el entero de stroops), no redondeados, para que cuadren en contabilidad.
 */
export function buildSalesCsv(
  sales: AuthorSaleDetail[],
  methodLabel: (method: AuthorSaleDetail['method']) => string,
): string {
  const rows = sales.map((sale) =>
    [
      sale.createdAt,
      sale.title,
      stroopsToUsdcExact(sale.amountStroops),
      stroopsToUsdcExact(sale.netStroops),
      methodLabel(sale.method),
      sale.txHash,
      explorerTxUrl(sale.txHash),
    ]
      .map(csvField)
      .join(','),
  )
  return [HEADER.join(','), ...rows].join('\r\n')
}
