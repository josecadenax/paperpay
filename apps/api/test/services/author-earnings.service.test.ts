import { describe, expect, it } from 'vitest';
import { RECENT_SALES_LIMIT, summarizeEarnings } from '../../src/services/author-earnings.service';
import type { ArticleRecord } from '../../src/store/articles.store';
import type { ArticleSale } from '../../src/store/payments.store';

function article(id: string, title: string): ArticleRecord {
  return {
    id,
    authorId: 'a1',
    title,
    authors: ['Etzel Garrido'],
    abstract: 'Un resumen breve.',
    publisher: 'Open Journal de Prueba',
    previewSnippet: 'Primeras líneas…',
    references: [],
    priceUsdc: 0.5,
    createdAt: '2026-12-22T00:00:00.000Z',
  };
}

let counter = 0;
function sale(paperId: string, amountStroops: string, publisherStroops?: string): ArticleSale {
  counter += 1;
  return {
    txHash: counter.toString(16).padStart(64, '0'),
    paperId,
    title: `Título de ${paperId}`,
    payer: 'GPAYER',
    amountStroops,
    method: 'x402',
    publisherStroops,
    createdAt: '2026-12-22T00:00:00.000Z',
  };
}

describe('summarizeEarnings', () => {
  it('returns zeros and one row per article when nothing was sold', () => {
    expect(summarizeEarnings([article('p1', 'Uno')], [])).toEqual({
      totals: { sales: 0, grossStroops: '0', netStroops: '0' },
      byArticle: [{ articleId: 'p1', title: 'Uno', sales: 0, grossStroops: '0', netStroops: '0' }],
      recent: [],
    });
  });

  it('adds several payments of the same article and keeps articles apart', () => {
    const result = summarizeEarnings(
      [article('p1', 'Uno'), article('p2', 'Dos')],
      [sale('p1', '7500000', '7350000'), sale('p2', '5000000', '4900000'), sale('p1', '7500000', '7350000')],
    );

    expect(result.totals).toEqual({ sales: 3, grossStroops: '20000000', netStroops: '19600000' });
    expect(result.byArticle).toEqual([
      { articleId: 'p1', title: 'Uno', sales: 2, grossStroops: '15000000', netStroops: '14700000' },
      { articleId: 'p2', title: 'Dos', sales: 1, grossStroops: '5000000', netStroops: '4900000' },
    ]);
  });

  it('counts a payment without a split as a sale with nothing received', () => {
    const result = summarizeEarnings([article('p1', 'Uno')], [sale('p1', '5000000'), sale('p1', '5000000', '4900000')]);

    expect(result.totals).toEqual({ sales: 2, grossStroops: '10000000', netStroops: '4900000' });
    expect(result.recent[0]).toMatchObject({ amountStroops: '5000000', netStroops: '0' });
  });

  it('uses the amount the network reported, not 98% of the price', () => {
    const result = summarizeEarnings([article('p1', 'Uno')], [sale('p1', '5000000', '4899999')]);
    expect(result.totals.netStroops).toBe('4899999');
  });

  it('adds amounts that do not fit in a number without losing stroops', () => {
    const big = '9007199254740993'; // 2^53 + 1
    const result = summarizeEarnings([article('p1', 'Uno')], [sale('p1', big, big), sale('p1', big, big)]);
    expect(result.totals.grossStroops).toBe('18014398509481986');
    expect(result.totals.netStroops).toBe('18014398509481986');
  });

  it('ignores a sale of an article that is not in the list', () => {
    const result = summarizeEarnings([article('p1', 'Uno')], [sale('otro', '5000000', '4900000')]);
    expect(result.totals.sales).toBe(0);
    expect(result.recent).toEqual([]);
  });

  it('sends only the most recent sales, in the order received, with their hash', () => {
    const sales = Array.from({ length: RECENT_SALES_LIMIT + 3 }, () => sale('p1', '5000000', '4900000'));
    const result = summarizeEarnings([article('p1', 'Uno')], sales);

    expect(result.totals.sales).toBe(RECENT_SALES_LIMIT + 3);
    expect(result.recent).toHaveLength(RECENT_SALES_LIMIT);
    expect(result.recent[0]).toEqual({
      articleId: 'p1',
      title: 'Título de p1',
      amountStroops: '5000000',
      netStroops: '4900000',
      createdAt: '2026-12-22T00:00:00.000Z',
      txHash: sales[0].txHash,
    });
  });
});
