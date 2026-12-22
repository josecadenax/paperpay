import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config';

/**
 * Migraciones del almacén durable, en orden. `PRAGMA user_version` guarda
 * cuántas ya se aplicaron. Una migración publicada no se edita: los cambios
 * van en una nueva al final de la lista.
 */
const MIGRATIONS: readonly string[] = [
  // 1 · Pagos verificados (#66). El hash de la transacción es la llave única:
  // un pago desbloquea un solo artículo para una sola wallet.
  `CREATE TABLE payments (
     tx_hash        TEXT PRIMARY KEY,
     paper_id       TEXT NOT NULL,
     payer          TEXT NOT NULL,
     amount_stroops TEXT NOT NULL,
     method         TEXT NOT NULL CHECK (method IN ('pollar', 'x402')),
     created_at     TEXT NOT NULL
   ) STRICT;
   CREATE INDEX payments_by_payer_paper ON payments (payer, paper_id);`,

  // 2 · Autores/editoriales (E5, #77). La wallet de cobro (la que recibe el 98%
  // en el contrato) vive aquí UNA sola vez. Los artículos la referencian por
  // author_id, no la copian: identidad del autor = su wallet.
  `CREATE TABLE authors (
     id            TEXT PRIMARY KEY,
     wallet        TEXT NOT NULL,
     display_name  TEXT NOT NULL,
     created_at    TEXT NOT NULL
   ) STRICT;`,

  // 3 · Artículos subidos por autores (E1/E4). Se ligan al autor por author_id;
  // su wallet de cobro se resuelve desde `authors`, no se copia aquí. Las listas
  // (autores que firman, referencias) se guardan como JSON en una sola columna.
  // El contenido es un PDF: se guarda como BLOB en la misma base (lo respalda el
  // mismo respaldo de la base) y se sube en un segundo paso, así que es nulo hasta
  // entonces.
  `CREATE TABLE articles (
     id              TEXT PRIMARY KEY,
     author_id       TEXT NOT NULL REFERENCES authors (id),
     title           TEXT NOT NULL,
     authors_json    TEXT NOT NULL,
     abstract        TEXT NOT NULL,
     publisher       TEXT NOT NULL,
     discipline      TEXT,
     doi             TEXT,
     preview_snippet TEXT NOT NULL,
     references_json TEXT NOT NULL,
     price_usdc      REAL NOT NULL,
     pdf_bytes       BLOB,
     pdf_filename    TEXT,
     pdf_size        INTEGER,
     pdf_uploaded_at TEXT,
     created_at      TEXT NOT NULL
   ) STRICT;
   CREATE INDEX articles_by_author ON articles (author_id);`,

  // 4 · Lo que recibió la editorial en cada pago (#92). Solo lo llenan los pagos
  // que pasan por el contrato de reparto, con el monto que Horizon reporta; queda
  // nulo en los pagos anteriores y en los que llegan enteros a la tesorería. El
  // índice sirve para sumar las ventas de los artículos de un autor.
  `ALTER TABLE payments ADD COLUMN publisher_stroops TEXT;
   CREATE INDEX payments_by_paper ON payments (paper_id);`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Abre (o crea) la base y aplica las migraciones pendientes. `:memory:` sirve para pruebas. */
export function openDatabase(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (current > MIGRATIONS.length) {
    throw new Error(`La base está en la versión ${current} y este código solo conoce hasta la ${MIGRATIONS.length}.`);
  }
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

let shared: DatabaseSync | undefined;

/** Base compartida del proceso, en `config.databasePath`. Se abre la primera vez que se pide. */
export function getDatabase(): DatabaseSync {
  shared ??= openDatabase(config.databasePath);
  return shared;
}
