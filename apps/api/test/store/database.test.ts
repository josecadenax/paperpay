import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, openDatabase } from '../../src/store/database';

const dirs: string[] = [];
function tempFile(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'paperpay-db-'));
  dirs.push(dir);
  return path.join(dir, 'nested', 'paperpay.db');
}

describe('openDatabase', () => {
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it('applies every migration on a new database', () => {
    const db = openDatabase(':memory:');
    const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    expect(user_version).toBe(SCHEMA_VERSION);
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'payments'").get();
    expect(table).toEqual({ name: 'payments' });
    db.close();
  });

  it('adds the publisher amount to payments, empty unless a payment sets it (#92)', () => {
    const db = openDatabase(':memory:');
    db.prepare(
      'INSERT INTO payments (tx_hash, paper_id, payer, amount_stroops, method, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('b'.repeat(64), 'paper', 'GPAYER', '5000000', 'x402', '2026-12-22T00:00:00.000Z');
    expect(db.prepare('SELECT publisher_stroops FROM payments').get()).toEqual({ publisher_stroops: null });
    db.close();
  });

  it('creates the parent folder and keeps rows after reopening the file', () => {
    const file = tempFile();
    const first = openDatabase(file);
    first.prepare(
      'INSERT INTO payments (tx_hash, paper_id, payer, amount_stroops, method, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('a'.repeat(64), 'paper', 'GPAYER', '5000000', 'pollar', '2026-12-14T00:00:00.000Z');
    first.close();

    const second = openDatabase(file);
    expect(second.prepare('SELECT COUNT(*) AS n FROM payments').get()).toEqual({ n: 1 });
    second.close();
  });

  it('refuses a database written by a newer version of the code', () => {
    const file = tempFile();
    const db = openDatabase(file);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    db.close();
    expect(() => openDatabase(file)).toThrow(/versión/);
  });
});
