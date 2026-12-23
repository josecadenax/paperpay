import type { AuthorArticleEarnings, AuthorEarnings, AuthorSale, AuthorSaleDetail } from '@paperpay/shared';
import type { ArticleRecord } from '../store/articles.store';
import type { ArticleSale } from '../store/payments.store';

/** Cuántas ventas recientes viajan en la respuesta. */
export const RECENT_SALES_LIMIT = 10;

/** Tamaño de página del historial de ventas: el que se usa si no se pide otro, y el tope. */
export const SALES_PAGE_DEFAULT_LIMIT = 50;
export const SALES_PAGE_MAX_LIMIT = 200;

/** Un pago guardado, como lo ve el autor: sin la wallet del lector. */
function toAuthorSale(sale: ArticleSale): AuthorSale {
  return {
    articleId: sale.paperId,
    title: sale.title,
    amountStroops: sale.amountStroops,
    netStroops: sale.publisherStroops ?? '0',
    createdAt: sale.createdAt,
    txHash: sale.txHash,
  };
}

/** Lo mismo para el historial, con el método del pago. */
export function toAuthorSaleDetail(sale: ArticleSale): AuthorSaleDetail {
  return { ...toAuthorSale(sale), method: sale.method };
}

/**
 * Suma las ventas de un autor (#92). Recibe sus artículos y los pagos ligados a
 * ellos, del más reciente al más antiguo. Los montos se suman como `bigint`.
 *
 * El neto es lo que la red le entregó a la editorial en cada pago, no un 98%
 * calculado: un pago sin reparto guardado suma al bruto y nada al neto.
 */
export function summarizeEarnings(articles: ArticleRecord[], sales: ArticleSale[]): AuthorEarnings {
  const sums = new Map<string, { sales: number; gross: bigint; net: bigint }>();
  for (const article of articles) sums.set(article.id, { sales: 0, gross: BigInt(0), net: BigInt(0) });

  let totalSales = 0;
  let totalGross = BigInt(0);
  let totalNet = BigInt(0);
  for (const sale of sales) {
    const sum = sums.get(sale.paperId);
    if (!sum) continue;
    const gross = BigInt(sale.amountStroops);
    const net = BigInt(sale.publisherStroops ?? '0');
    sum.sales += 1;
    sum.gross += gross;
    sum.net += net;
    totalSales += 1;
    totalGross += gross;
    totalNet += net;
  }

  const byArticle: AuthorArticleEarnings[] = articles.map((article) => {
    const sum = sums.get(article.id)!;
    return {
      articleId: article.id,
      title: article.title,
      sales: sum.sales,
      grossStroops: sum.gross.toString(),
      netStroops: sum.net.toString(),
    };
  });

  const recent = sales
    .filter((sale) => sums.has(sale.paperId))
    .slice(0, RECENT_SALES_LIMIT)
    .map(toAuthorSale);

  return {
    totals: { sales: totalSales, grossStroops: totalGross.toString(), netStroops: totalNet.toString() },
    byArticle,
    recent,
  };
}
