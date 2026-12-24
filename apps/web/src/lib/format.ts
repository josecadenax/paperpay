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
 * Monto en USDC a partir de stroops, con la precisión exacta de la red (hasta 7
 * decimales, sin ceros de más) y sin sufijo. Trabaja sobre el texto del entero, no
 * sobre `number`, así no hay error de punto flotante: "7350000" → "0.735".
 */
export function stroopsToUsdcExact(stroops: string): string {
  const total = BigInt(stroops)
  const negative = total < 0n
  const abs = (negative ? -total : total).toString().padStart(8, '0')
  const whole = abs.slice(0, -7)
  const frac = abs.slice(-7).replace(/0+$/, '')
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`
}

/**
 * Monto en USDC para mostrar, exacto (no redondeado) y con el sufijo, con dos
 * decimales como mínimo: "7350000" → "0.735 USDC", "5000000" → "0.50 USDC". Así la
 * cifra del panel coincide al decimal con el explorador (importa para el entregable 2).
 */
export function formatStroopsUsdc(stroops: string): string {
  const exact = stroopsToUsdcExact(stroops)
  const [whole, frac = ''] = exact.split('.')
  return `${whole}.${frac.padEnd(2, '0')} USDC`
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
