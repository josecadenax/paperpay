import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { getDatabase } from './database';

/** Cómo llegó el pago: verificado por hash (Pollar) o liquidado por la API (x402 / Freighter). */
export type PaymentMethod = 'pollar' | 'x402';

export interface PaymentRecord {
  txHash: string;
  paperId: string;
  /** Wallet que pagó (y la única que puede usar este pago). */
  payer: string;
  /** Monto en stroops de USDC (7 decimales), como texto para no perder precisión. */
  amountStroops: string;
  method: PaymentMethod;
  /**
   * Lo que la red le entregó a la editorial en este pago, en stroops. Solo existe
   * en los pagos que pasaron por el contrato de reparto; ausente en el resto.
   */
  publisherStroops?: string;
  /** Cuándo lo guardó la API (ISO 8601). */
  createdAt: string;
}

/** Un pago junto con el título del artículo que desbloqueó. */
export interface ArticleSale extends PaymentRecord {
  title: string;
}

interface PaymentRow {
  tx_hash: string;
  paper_id: string;
  payer: string;
  amount_stroops: string;
  method: PaymentMethod;
  publisher_stroops: string | null;
  created_at: string;
}

interface SaleRow extends PaymentRow {
  title: string;
}

/** Registro durable de pagos: sobrevive reinicios y redeploys (#66). */
export class PaymentStore {
  private readonly selectByHash: StatementSync;
  private readonly insert: StatementSync;
  private readonly selectByAuthor: StatementSync;
  private readonly selectPageByAuthor: StatementSync;
  private readonly countByAuthorStmt: StatementSync;

  public constructor(db: DatabaseSync) {
    this.selectByHash = db.prepare('SELECT * FROM payments WHERE tx_hash = ?');
    this.insert = db.prepare(
      `INSERT INTO payments (tx_hash, paper_id, payer, amount_stroops, method, publisher_stroops, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tx_hash) DO NOTHING`,
    );
    // El JOIN deja fuera los pagos de un artículo que ya se borró. rowid desempata
    // dos pagos guardados en el mismo milisegundo: el último entra primero.
    this.selectByAuthor = db.prepare(
      `SELECT p.*, a.title AS title
         FROM payments p
         JOIN articles a ON a.id = p.paper_id
        WHERE a.author_id = ?
        ORDER BY p.created_at DESC, p.rowid DESC`,
    );
    // Mismo filtro y mismo orden que la lista completa, de a una página.
    this.selectPageByAuthor = db.prepare(
      `SELECT p.*, a.title AS title
         FROM payments p
         JOIN articles a ON a.id = p.paper_id
        WHERE a.author_id = ?
        ORDER BY p.created_at DESC, p.rowid DESC
        LIMIT ? OFFSET ?`,
    );
    this.countByAuthorStmt = db.prepare(
      `SELECT COUNT(*) AS total
         FROM payments p
         JOIN articles a ON a.id = p.paper_id
        WHERE a.author_id = ?`,
    );
  }

  public get(txHash: string): PaymentRecord | undefined {
    const row = this.selectByHash.get(txHash) as PaymentRow | undefined;
    return row ? toRecord(row) : undefined;
  }

  /**
   * Guarda el pago si su hash es nuevo y devuelve lo que quedó guardado. Si el
   * hash ya existía, devuelve el registro original sin cambiarlo: quien llama
   * revisa que el artículo y la wallet coincidan.
   */
  public save(payment: Omit<PaymentRecord, 'createdAt'>): PaymentRecord {
    this.insert.run(
      payment.txHash,
      payment.paperId,
      payment.payer,
      payment.amountStroops,
      payment.method,
      payment.publisherStroops ?? null,
      new Date().toISOString(),
    );
    return this.get(payment.txHash)!;
  }

  /** Pagos de los artículos que hoy tiene un autor, del más reciente al más antiguo. */
  public listByAuthor(authorId: string): ArticleSale[] {
    return (this.selectByAuthor.all(authorId) as unknown as SaleRow[]).map((row) => ({
      ...toRecord(row),
      title: row.title,
    }));
  }

  /** Una página de esas mismas ventas: `limit` filas a partir de `offset`. */
  public pageByAuthor(authorId: string, limit: number, offset: number): ArticleSale[] {
    return (this.selectPageByAuthor.all(authorId, limit, offset) as unknown as SaleRow[]).map((row) => ({
      ...toRecord(row),
      title: row.title,
    }));
  }

  /** Cuántas ventas tiene el autor en los artículos que hoy son suyos. */
  public countByAuthor(authorId: string): number {
    return (this.countByAuthorStmt.get(authorId) as { total: number }).total;
  }
}

function toRecord(row: PaymentRow): PaymentRecord {
  return {
    txHash: row.tx_hash,
    paperId: row.paper_id,
    payer: row.payer,
    amountStroops: row.amount_stroops,
    method: row.method,
    publisherStroops: row.publisher_stroops ?? undefined,
    createdAt: row.created_at,
  };
}

let shared: PaymentStore | undefined;

/** Almacén de pagos del proceso, sobre la base compartida. */
export function getPaymentStore(): PaymentStore {
  shared ??= new PaymentStore(getDatabase());
  return shared;
}
