import { Keypair, Networks, StrKey, WebAuth } from '@stellar/stellar-sdk';
import { SEP10_CHALLENGE_TIMEOUT_SECONDS } from '@paperpay/shared';
import { config } from '../config';

/**
 * Reto SEP-10 para probar que una wallet es de quien dice (E5, #77). El servidor
 * arma un reto (una transacción que no mueve fondos), la wallet lo firma y el
 * servidor verifica la firma. Nadie que no tenga la llave privada puede producirla,
 * así que una firma válida prueba identidad. El reto caduca pronto para que una
 * firma vieja no sirva después.
 *
 * Usa `WebAuth` del stellar-sdk: nada de criptografía a mano.
 */
export class Sep10Service {
  private readonly serverKeypair: Keypair;
  private readonly homeDomain: string;
  private readonly networkPassphrase = Networks.TESTNET;

  public constructor() {
    this.homeDomain = config.authDomain;
    if (config.sep10ServerSecret) {
      this.serverKeypair = Keypair.fromSecret(config.sep10ServerSecret);
    } else {
      // Sin secreto fijo: llave efímera por proceso. Sirve para desarrollo, pero un
      // reto emitido antes de un reinicio ya no verifica. En producción se fija
      // SEP10_SERVER_SECRET para que la identidad del servidor sea estable.
      this.serverKeypair = Keypair.random();
      console.warn(
        '[sep10Service] SEP10_SERVER_SECRET sin definir: usando llave efímera. Los retos no sobreviven a un reinicio.',
      );
    }
  }

  /** Arma y firma un reto SEP-10 para `wallet`. Devuelve el XDR que la wallet debe firmar. */
  public buildChallenge(wallet: string): string {
    if (!StrKey.isValidEd25519PublicKey(wallet)) {
      throw new Error('La wallet no es una llave pública Stellar válida.');
    }
    return WebAuth.buildChallengeTx(
      this.serverKeypair,
      wallet,
      this.homeDomain,
      SEP10_CHALLENGE_TIMEOUT_SECONDS,
      this.networkPassphrase,
      this.homeDomain,
    );
  }

  /**
   * Verifica un reto firmado y devuelve la wallet que probó identidad. Lanza si el
   * reto no es nuestro, caducó, o la firma de la wallet falta o no corresponde.
   */
  public verifyChallenge(signedXdr: string): { wallet: string } {
    const { clientAccountID } = WebAuth.readChallengeTx(
      signedXdr,
      this.serverKeypair.publicKey(),
      this.networkPassphrase,
      this.homeDomain,
      this.homeDomain,
    );
    // Exige la firma del servidor y la de la propia wallet del cliente.
    const signers = WebAuth.verifyChallengeTxSigners(
      signedXdr,
      this.serverKeypair.publicKey(),
      this.networkPassphrase,
      [clientAccountID],
      this.homeDomain,
      this.homeDomain,
    );
    if (!signers.includes(clientAccountID)) {
      throw new Error('El reto no está firmado por la wallet.');
    }
    return { wallet: clientAccountID };
  }
}

export const sep10Service = new Sep10Service();
