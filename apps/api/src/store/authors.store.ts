import { StrKey } from '@stellar/stellar-sdk';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { getDatabase } from './database';

/** Autor o editorial dueño de artículos. Su wallet es la que cobra el 98% (E5, #77). */
export interface AuthorRecord {
  /** Identificador estable; lo referencia el artículo (`authorId`). */
  id: string;
  /** Dirección Stellar (G...) de cobro. Es también la identidad del autor. */
  wallet: string;
  /** Nombre visible de la editorial o autor. */
  displayName: string;
  /** Cuándo se guardó por primera vez (ISO 8601). */
  createdAt: string;
}

interface AuthorRow {
  id: string;
  wallet: string;
  display_name: string;
  created_at: string;
}

/** Registro durable de autores: la wallet de cobro vive aquí una sola vez (#77). */
export class AuthorStore {
  private readonly selectById: StatementSync;
  private readonly selectByWallet: StatementSync;
  private readonly selectAll: StatementSync;
  private readonly upsertStmt: StatementSync;
  private readonly insertIfAbsentStmt: StatementSync;

  public constructor(db: DatabaseSync) {
    this.selectById = db.prepare('SELECT * FROM authors WHERE id = ?');
    this.selectByWallet = db.prepare('SELECT * FROM authors WHERE wallet = ? LIMIT 1');
    this.selectAll = db.prepare('SELECT * FROM authors ORDER BY id');
    // La wallet puede cambiar (p. ej. del placeholder a la real): en conflicto
    // de id se actualiza la wallet y el nombre, nunca la fecha de alta.
    this.upsertStmt = db.prepare(
      `INSERT INTO authors (id, wallet, display_name, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET wallet = excluded.wallet, display_name = excluded.display_name`,
    );
    // Solo inserta si el id no existe: no pisa una wallet ya guardada (p. ej. la que
    // un autor fijó con su reto). Lo usa la siembra en cada arranque.
    this.insertIfAbsentStmt = db.prepare(
      `INSERT INTO authors (id, wallet, display_name, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO NOTHING`,
    );
  }

  public get(id: string): AuthorRecord | undefined {
    const row = this.selectById.get(id) as AuthorRow | undefined;
    return row ? toRecord(row) : undefined;
  }

  /** Autor cuya wallet de cobro es `wallet`, si existe. Resuelve la sesión del autor. */
  public findByWallet(wallet: string): AuthorRecord | undefined {
    const row = this.selectByWallet.get(wallet) as AuthorRow | undefined;
    return row ? toRecord(row) : undefined;
  }

  public all(): AuthorRecord[] {
    return (this.selectAll.all() as unknown as AuthorRow[]).map(toRecord);
  }

  /** Guarda o actualiza un autor. Rechaza una wallet que no sea una llave Stellar válida. */
  public upsert(author: Omit<AuthorRecord, 'createdAt'>): AuthorRecord {
    this.assertValidWallet(author);
    this.upsertStmt.run(author.id, author.wallet, author.displayName, new Date().toISOString());
    return this.get(author.id)!;
  }

  /**
   * Inserta un autor solo si su id no existe; si ya existe, no lo toca. Idempotente
   * y sin pisar la wallet guardada, para sembrar el piloto en cada arranque.
   */
  public insertIfAbsent(author: Omit<AuthorRecord, 'createdAt'>): AuthorRecord {
    this.assertValidWallet(author);
    this.insertIfAbsentStmt.run(author.id, author.wallet, author.displayName, new Date().toISOString());
    return this.get(author.id)!;
  }

  private assertValidWallet(author: Omit<AuthorRecord, 'createdAt'>): void {
    if (!StrKey.isValidEd25519PublicKey(author.wallet)) {
      throw new Error(`Wallet de autor inválida para ${author.id}: no es una llave pública Stellar.`);
    }
  }
}

function toRecord(row: AuthorRow): AuthorRecord {
  return {
    id: row.id,
    wallet: row.wallet,
    displayName: row.display_name,
    createdAt: row.created_at,
  };
}

let shared: AuthorStore | undefined;

/** Almacén de autores del proceso, sobre la base compartida. */
export function getAuthorStore(): AuthorStore {
  shared ??= new AuthorStore(getDatabase());
  return shared;
}
