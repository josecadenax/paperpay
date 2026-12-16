import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadConfig() {
  vi.resetModules();
  return (await import('../src/config')).config;
}

describe('config.host', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('queda vacío sin HOST, para escuchar en todas las interfaces como antes', async () => {
    vi.stubEnv('HOST', '');
    expect((await loadConfig()).host).toBe('');
  });

  it('toma HOST para escuchar solo en esa interfaz', async () => {
    vi.stubEnv('HOST', ' 127.0.0.1 ');
    expect((await loadConfig()).host).toBe('127.0.0.1');
  });
});

describe('config.splitterContractId', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('queda vacío sin SPLITTER_CONTRACT_ID: se cobra con el pago directo de siempre', async () => {
    vi.stubEnv('SPLITTER_CONTRACT_ID', '');
    expect((await loadConfig()).splitterContractId).toBe('');
  });

  it('toma SPLITTER_CONTRACT_ID sin espacios', async () => {
    vi.stubEnv('SPLITTER_CONTRACT_ID', ' CDE74TBPPVOQLAU4KQBRPS7QFHU3LG7XFX3T345EHYVDXZXPK5JGENIN ');
    expect((await loadConfig()).splitterContractId).toBe('CDE74TBPPVOQLAU4KQBRPS7QFHU3LG7XFX3T345EHYVDXZXPK5JGENIN');
  });
});
