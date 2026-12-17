import { describe, expect, it } from 'vitest';
import { AuthorStore } from '../../src/store/authors.store';
import { openDatabase } from '../../src/store/database';

const WALLET_A = 'GAB2NXBPZMJEPZPXMAAEZDJA7SB6ZQRHTT2KF4Z7LMOEAJKSP4JBCWRV';
const WALLET_B = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

function newStore(): AuthorStore {
  return new AuthorStore(openDatabase(':memory:'));
}

describe('AuthorStore', () => {
  it('saves an author and reads it back', () => {
    const store = newStore();
    const saved = store.upsert({ id: 'etzel', wallet: WALLET_A, displayName: 'Etzel Garrido' });
    expect(saved.wallet).toBe(WALLET_A);
    expect(saved.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(store.get('etzel')).toEqual(saved);
  });

  it('returns undefined for an unknown author', () => {
    expect(newStore().get('missing')).toBeUndefined();
  });

  it('updates the wallet on conflict without duplicating the row', () => {
    const store = newStore();
    const first = store.upsert({ id: 'etzel', wallet: WALLET_A, displayName: 'Etzel' });
    const second = store.upsert({ id: 'etzel', wallet: WALLET_B, displayName: 'Etzel Garrido' });
    expect(store.all()).toHaveLength(1);
    expect(second.wallet).toBe(WALLET_B);
    expect(second.displayName).toBe('Etzel Garrido');
    // La fecha de alta no se mueve al actualizar.
    expect(second.createdAt).toBe(first.createdAt);
  });

  it('rejects a wallet that is not a valid Stellar key', () => {
    const store = newStore();
    expect(() => store.upsert({ id: 'bad', wallet: 'not-a-key', displayName: 'X' })).toThrow(/inválida/);
  });

  it('finds an author by wallet', () => {
    const store = newStore();
    store.upsert({ id: 'etzel', wallet: WALLET_A, displayName: 'Etzel Garrido' });
    expect(store.findByWallet(WALLET_A)?.id).toBe('etzel');
    expect(store.findByWallet(WALLET_B)).toBeUndefined();
  });

  it('insertIfAbsent does not overwrite an existing author wallet', () => {
    const store = newStore();
    store.upsert({ id: 'etzel', wallet: WALLET_B, displayName: 'Etzel Garrido' });
    // Vuelve a sembrar con el placeholder: no debe pisar la wallet ya guardada.
    store.insertIfAbsent({ id: 'etzel', wallet: WALLET_A, displayName: 'Seed' });
    expect(store.all()).toHaveLength(1);
    expect(store.get('etzel')?.wallet).toBe(WALLET_B);
    expect(store.get('etzel')?.displayName).toBe('Etzel Garrido');
  });

  it('insertIfAbsent inserts a new author', () => {
    const store = newStore();
    store.insertIfAbsent({ id: 'nuevo', wallet: WALLET_A, displayName: 'Nuevo' });
    expect(store.get('nuevo')?.wallet).toBe(WALLET_A);
  });
});
