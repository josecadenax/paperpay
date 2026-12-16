import { describe, expect, it } from 'vitest';
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { Sep10Service } from '../../src/services/sep10.service';

// Firma el reto con la wallet, como haría Freighter/Pollar, y devuelve el XDR firmado.
function signAsWallet(challengeXdr: string, wallet: Keypair): string {
  const tx = TransactionBuilder.fromXDR(challengeXdr, Networks.TESTNET);
  tx.sign(wallet);
  return tx.toXDR();
}

describe('Sep10Service', () => {
  it('builds a challenge the wallet can sign and verifies its identity', () => {
    const service = new Sep10Service();
    const wallet = Keypair.random();

    const challenge = service.buildChallenge(wallet.publicKey());
    const signed = signAsWallet(challenge, wallet);

    expect(service.verifyChallenge(signed).wallet).toBe(wallet.publicKey());
  });

  it('rejects an unsigned challenge', () => {
    const service = new Sep10Service();
    const wallet = Keypair.random();
    const challenge = service.buildChallenge(wallet.publicKey());
    // Sin la firma de la wallet no prueba identidad.
    expect(() => service.verifyChallenge(challenge)).toThrow();
  });

  it('rejects a challenge signed by a different wallet', () => {
    const service = new Sep10Service();
    const wallet = Keypair.random();
    const impostor = Keypair.random();
    const challenge = service.buildChallenge(wallet.publicKey());
    const signed = signAsWallet(challenge, impostor);
    expect(() => service.verifyChallenge(signed)).toThrow();
  });

  it('rejects a wallet that is not a valid Stellar key', () => {
    const service = new Sep10Service();
    expect(() => service.buildChallenge('not-a-key')).toThrow(/válida/);
  });
});
