import {
  DEFAULT_PAPER_PRICE_USDC,
  PAPER_PRICE_MAX_USDC,
  PAPER_PRICE_MIN_USDC,
} from './constants';

// Stroops por 1 USDC (Stellar usa 7 decimales).
export const STROOPS_PER_USDC = 10_000_000;

/**
 * Convierte un monto en USDC (decimal) a stroops como string entero.
 * Redondea al stroop más cercano para evitar errores de punto flotante.
 */
export function usdcToStroops(usdc: number): string {
  return BigInt(Math.round(usdc * STROOPS_PER_USDC)).toString();
}

/**
 * Convierte un monto decimal de Stellar/Horizon (ej. "0.5000000") a stroops.
 * Devuelve null si el formato no es válido.
 */
export function parseStroops(amount: string | undefined): bigint | null {
  if (!amount || !/^\d+(?:\.\d{1,7})?$/.test(amount)) return null;
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(`${whole}${fraction.padEnd(7, '0')}`);
}

/**
 * Resuelve el precio efectivo de un artículo en USDC, acotado al rango de
 * micropago permitido [PAPER_PRICE_MIN_USDC, PAPER_PRICE_MAX_USDC]. Un valor
 * ausente o inválido cae al precio por defecto; uno fuera de rango se acota.
 * El cobro queda siempre dentro de la banda, aunque el dato venga mal.
 */
export function resolvePaperPriceUsdc(priceUsdc: unknown): number {
  const value = typeof priceUsdc === 'number' ? priceUsdc : Number(priceUsdc);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_PAPER_PRICE_USDC;
  if (value < PAPER_PRICE_MIN_USDC) return PAPER_PRICE_MIN_USDC;
  if (value > PAPER_PRICE_MAX_USDC) return PAPER_PRICE_MAX_USDC;
  return value;
}

/** Precio efectivo del artículo en stroops (string), acotado al rango. */
export function resolvePaperPriceStroops(priceUsdc: unknown): string {
  return usdcToStroops(resolvePaperPriceUsdc(priceUsdc));
}
