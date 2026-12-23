import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { ArticleStore } from '../../src/store/articles.store';
import { AuthorStore } from '../../src/store/authors.store';
import { openDatabase } from '../../src/store/database';
import { PaymentStore } from '../../src/store/payments.store';

const PAYER = 'GPAYER';

function newStores(): { authors: AuthorStore; articles: ArticleStore; payments: PaymentStore } {
  const db = openDatabase(':memory:');
  return { authors: new AuthorStore(db), articles: new ArticleStore(db), payments: new PaymentStore(db) };
}

function newArticle(articles: ArticleStore, authorId: string, title: string): string {
  return articles.create({
    authorId,
    title,
    authors: ['Etzel Garrido'],
    abstract: 'Un resumen breve.',
    publisher: 'Open Journal de Prueba',
    previewSnippet: 'Primeras líneas…',
    references: [],
    priceUsdc: 0.5,
  }).id;
}

describe('PaymentStore', () => {
  it('keeps what the publisher received only when the payment brings it', () => {
    const { payments } = newStores();
    payments.save({ txHash: '1'.repeat(64), paperId: 'p', payer: PAYER, amountStroops: '5000000', method: 'x402', publisherStroops: '4900000' });
    payments.save({ txHash: '2'.repeat(64), paperId: 'p', payer: PAYER, amountStroops: '5000000', method: 'pollar' });

    expect(payments.get('1'.repeat(64))?.publisherStroops).toBe('4900000');
    expect(payments.get('2'.repeat(64))?.publisherStroops).toBeUndefined();
  });

  it('does not change the stored publisher amount when the same hash is saved again', () => {
    const { payments } = newStores();
    payments.save({ txHash: '1'.repeat(64), paperId: 'p', payer: PAYER, amountStroops: '5000000', method: 'x402', publisherStroops: '4900000' });
    const again = payments.save({ txHash: '1'.repeat(64), paperId: 'p', payer: PAYER, amountStroops: '5000000', method: 'x402', publisherStroops: '1' });
    expect(again.publisherStroops).toBe('4900000');
  });

  it('lists the sales of one author, newest first, with the article title', () => {
    const { authors, articles, payments } = newStores();
    authors.upsert({ id: 'a1', wallet: Keypair.random().publicKey(), displayName: 'Etzel' });
    authors.upsert({ id: 'a2', wallet: Keypair.random().publicKey(), displayName: 'Daniela' });
    const mine = newArticle(articles, 'a1', 'Mío');
    const theirs = newArticle(articles, 'a2', 'Ajeno');

    payments.save({ txHash: '1'.repeat(64), paperId: mine, payer: PAYER, amountStroops: '5000000', method: 'x402', publisherStroops: '4900000' });
    payments.save({ txHash: '2'.repeat(64), paperId: theirs, payer: PAYER, amountStroops: '5000000', method: 'x402', publisherStroops: '4900000' });
    payments.save({ txHash: '3'.repeat(64), paperId: mine, payer: 'GOTRO', amountStroops: '5000000', method: 'pollar' });
    // Artículo del catálogo del piloto: no está en `articles`, no es de ningún autor.
    payments.save({ txHash: '4'.repeat(64), paperId: 'autonomous-ai-micropayments', payer: PAYER, amountStroops: '5000000', method: 'x402' });

    const sales = payments.listByAuthor('a1');
    expect(sales.map((sale) => sale.txHash)).toEqual(['3'.repeat(64), '1'.repeat(64)]);
    expect(sales.every((sale) => sale.title === 'Mío' && sale.paperId === mine)).toBe(true);
    expect(payments.listByAuthor('a2')).toHaveLength(1);
    expect(payments.listByAuthor('nadie')).toEqual([]);
  });

  it('leaves out the sales of an article that was deleted', () => {
    const { authors, articles, payments } = newStores();
    authors.upsert({ id: 'a1', wallet: Keypair.random().publicKey(), displayName: 'Etzel' });
    const id = newArticle(articles, 'a1', 'Borrado');
    payments.save({ txHash: '1'.repeat(64), paperId: id, payer: PAYER, amountStroops: '5000000', method: 'x402' });
    articles.delete(id);

    expect(payments.listByAuthor('a1')).toEqual([]);
    // El pago sigue guardado: el hash no se puede reusar.
    expect(payments.get('1'.repeat(64))).toBeDefined();
  });

  it('pages the sales of one author in the same order as the full list', () => {
    const { authors, articles, payments } = newStores();
    authors.upsert({ id: 'a1', wallet: Keypair.random().publicKey(), displayName: 'Etzel' });
    authors.upsert({ id: 'a2', wallet: Keypair.random().publicKey(), displayName: 'Daniela' });
    const mine = newArticle(articles, 'a1', 'Mío');
    const theirs = newArticle(articles, 'a2', 'Ajeno');
    for (let i = 1; i <= 5; i += 1) {
      payments.save({ txHash: String(i).repeat(64), paperId: mine, payer: PAYER, amountStroops: '5000000', method: 'x402' });
    }
    payments.save({ txHash: '9'.repeat(64), paperId: theirs, payer: PAYER, amountStroops: '5000000', method: 'x402' });

    expect(payments.countByAuthor('a1')).toBe(5);
    expect(payments.countByAuthor('nadie')).toBe(0);

    const all = payments.listByAuthor('a1').map((sale) => sale.txHash);
    const pages = [0, 2, 4, 6].flatMap((offset) => payments.pageByAuthor('a1', 2, offset).map((sale) => sale.txHash));
    expect(pages).toEqual(all);
    expect(payments.pageByAuthor('a1', 2, 4)).toHaveLength(1);
    expect(payments.pageByAuthor('a1', 2, 0)[0].title).toBe('Mío');
  });

  it('stops counting the sales of a deleted article in the pages too', () => {
    const { authors, articles, payments } = newStores();
    authors.upsert({ id: 'a1', wallet: Keypair.random().publicKey(), displayName: 'Etzel' });
    const id = newArticle(articles, 'a1', 'Borrado');
    payments.save({ txHash: '1'.repeat(64), paperId: id, payer: PAYER, amountStroops: '5000000', method: 'x402' });
    articles.delete(id);

    expect(payments.countByAuthor('a1')).toBe(0);
    expect(payments.pageByAuthor('a1', 10, 0)).toEqual([]);
  });
});
