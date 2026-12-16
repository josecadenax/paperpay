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
  /** Cuándo lo guardó la API (ISO 8601). */
  createdAt: string;
}

interface PaymentRow {
  tx_hash: string;
  paper_id: string;
  payer: string;
  amount_stroops: string;
  method: PaymentMethod;
  created_at: string;
}

/** Registro durable de pagos: sobrevive reinicios y redeploys (#66). */
export class PaymentStore {
  private readonly selectByHash: StatementSync;
  private readonly insert: StatementSync;

  public constructor(db: DatabaseSync) {
    this.selectByHash = db.prepare('SELECT * FROM payments WHERE tx_hash = ?');
    this.insert = db.prepare(
      `INSERT INTO payments (tx_hash, paper_id, payer, amount_stroops, method, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (tx_hash) DO NOTHING`,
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
      new Date().toISOString(),
    );
    return this.get(payment.txHash)!;
  }
}

function toRecord(row: PaymentRow): PaymentRecord {
  return {
    txHash: row.tx_hash,
    paperId: row.paper_id,
    payer: row.payer,
    amountStroops: row.amount_stroops,
    method: row.method,
    createdAt: row.created_at,
  };
}

let shared: PaymentStore | undefined;

/** Almacén de pagos del proceso, sobre la base compartida. */
export function getPaymentStore(): PaymentStore {
  shared ??= new PaymentStore(getDatabase());
  return shared;
}
