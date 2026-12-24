export function formatLongDate(iso: string): string {
  return new Intl.DateTimeFormat('es-MX', { year: 'numeric', month: 'long', day: 'numeric' }).format(
    new Date(`${iso.slice(0, 10)}T12:00:00`),
  )
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso))
}

export function shortHash(hash: string, size = 8): string {
  return hash.length <= size * 2 ? hash : `${hash.slice(0, size)}...${hash.slice(-size)}`
}

/** Monto en USDC con dos decimales, p. ej. "0.75 USDC". */
export function formatUsdc(amount: number): string {
  return `${amount.toFixed(2)} USDC`
}

/** Precio en USDC con el signo de dólar, p. ej. "$0.75 USDC". */
export function formatUsdcPrice(amount: number): string {
  return `$${formatUsdc(amount)}`
}

/**
 * Monto en USDC con dos decimales a partir de stroops (entero de 7 decimales, p. ej. "7350000").
 * Redondea desde el entero con `bigint`, a la mitad hacia arriba, sin pasar por `number`:
 * así 0.735 sale "0.74 USDC" y no "0.73" (que es lo que daría `(0.735).toFixed(2)`).
 */
export function formatStroopsUsdc(stroops: string): string {
  const total = BigInt(stroops)
  const negative = total < 0n
  const abs = negative ? -total : total
  // 0.01 USDC = 100000 stroops; redondea al centésimo más cercano (mitad hacia arriba).
  const hundredths = (abs + 50_000n) / 100_000n
  const whole = hundredths / 100n
  const frac = (hundredths % 100n).toString().padStart(2, '0')
  return `${negative ? '-' : ''}${whole.toString()}.${frac} USDC`
}

/**
 * Monto en USDC a partir de stroops, con la precisión exacta de la red (hasta 7
 * decimales, sin ceros de más) y sin sufijo. Para la descarga en CSV, donde conviene
 * el valor exacto (0.735) y no el redondeado a dos decimales que ve el autor.
 */
export function stroopsToUsdcExact(stroops: string): string {
  const total = BigInt(stroops)
  const negative = total < 0n
  const abs = (negative ? -total : total).toString().padStart(8, '0')
  const whole = abs.slice(0, -7)
  const frac = abs.slice(-7).replace(/0+$/, '')
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`
}

/** Enlace a la transacción en el explorador de Stellar (testnet, igual que el recibo). */
export function explorerTxUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`
}

export function formatShortDateTime(iso: string): string {
  return new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(
    new Date(iso),
  )
}
