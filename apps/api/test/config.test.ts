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
