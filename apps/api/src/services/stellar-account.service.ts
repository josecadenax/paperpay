import { USDC_TESTNET_ISSUER } from '@paperpay/shared';
import { config } from '../config';

interface HorizonBalance {
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
}

/**
 * ¿La wallet tiene trustline de USDC? La wallet de cobro de un autor la necesita:
 * sin ella, el `pay` del contrato falla entero y el lector no puede comprar (#77,
 * nota de Fer en #83). Una cuenta que aún no existe en la red tampoco la tiene.
 */
export async function hasUsdcTrustline(wallet: string): Promise<boolean> {
  const res = await fetch(`${config.horizonUrl}/accounts/${wallet}`, {
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  // 404: la cuenta no existe todavía, así que no hay trustline.
  if (!res || !res.ok) return false;

  const body = (await res.json()) as { balances?: HorizonBalance[] };
  return (body.balances ?? []).some(
    (balance) =>
      balance.asset_code === 'USDC' &&
      balance.asset_issuer === USDC_TESTNET_ISSUER &&
      balance.asset_type?.startsWith('credit_alphanum'),
  );
}
