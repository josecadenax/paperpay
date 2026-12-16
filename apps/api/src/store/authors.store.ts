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
  private readonly selectAll: StatementSync;
  private readonly upsertStmt: StatementSync;

  public constructor(db: DatabaseSync) {
    this.selectById = db.prepare('SELECT * FROM authors WHERE id = ?');
    this.selectAll = db.prepare('SELECT * FROM authors ORDER BY id');
    // La wallet puede cambiar (p. ej. del placeholder a la real): en conflicto
    // de id se actualiza la wallet y el nombre, nunca la fecha de alta.
    this.upsertStmt = db.prepare(
      `INSERT INTO authors (id, wallet, display_name, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET wallet = excluded.wallet, display_name = excluded.display_name`,
    );
  }

  public get(id: string): AuthorRecord | undefined {
    const row = this.selectById.get(id) as AuthorRow | undefined;
    return row ? toRecord(row) : undefined;
  }

  public all(): AuthorRecord[] {
    return (this.selectAll.all() as unknown as AuthorRow[]).map(toRecord);
  }

  /** Guarda o actualiza un autor. Rechaza una wallet que no sea una llave Stellar válida. */
  public upsert(author: Omit<AuthorRecord, 'createdAt'>): AuthorRecord {
    if (!StrKey.isValidEd25519PublicKey(author.wallet)) {
      throw new Error(`Wallet de autor inválida para ${author.id}: no es una llave pública Stellar.`);
    }
    this.upsertStmt.run(author.id, author.wallet, author.displayName, new Date().toISOString());
    return this.get(author.id)!;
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
