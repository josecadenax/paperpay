import {
  STELLAR_NETWORK,
  USDC_TESTNET_ISSUER,
  parseStroops,
} from '@paperpay/shared';
import { config } from '../config';
import { PaymentStore, getPaymentStore, type PaymentRecord } from '../store/payments.store';

interface HorizonTransaction {
  successful?: boolean;
  created_at?: string;
  source_account?: string;
}

interface HorizonPaymentOperation {
  type?: string;
  from?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
}

interface HorizonCollection<T> {
  _embedded?: { records?: T[] };
}

export interface VerifiedPayment {
  txHash: string;
  paperId: string;
  signerPublicKey: string;
  /** Precio del artículo en stroops; el pago on-chain debe coincidir (E2). */
  amountStroops: string;
}

export class PaymentVerificationError extends Error {
  public constructor(
    public readonly status: 400 | 402 | 409 | 502,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentVerificationError';
  }
}

/**
 * Verifica los pagos que manda Pollar. Cada pago verificado queda en el
 * almacén durable (#66): un reinicio no lo borra y el mismo hash no sirve para
 * otro artículo ni para otra wallet. `pending` solo evita consultar Horizon dos
 * veces a la vez por el mismo hash dentro de este proceso.
 */
export class PaymentVerificationService {
  private readonly pending = new Map<string, Promise<VerifiedPayment>>();

  /** Sin `store`, usa el almacén compartido del proceso. Las pruebas pasan uno propio. */
  public constructor(private readonly storeOverride?: PaymentStore) {}

  public async verifyByHash(input: VerifiedPayment): Promise<VerifiedPayment> {
    this.validateInput(input);

    const receipt = this.store().get(input.txHash);
    if (receipt) return this.requireSameReceipt(toVerifiedPayment(receipt), input);

    const inFlight = this.pending.get(input.txHash);
    if (inFlight) {
      return this.requireSameReceipt(await inFlight, input);
    }

    const verification = this.verifyOnHorizon(input)
      .then((amountStroops) => {
        const saved = this.store().save({
          txHash: input.txHash,
          paperId: input.paperId,
          payer: input.signerPublicKey,
          amountStroops,
          method: 'pollar',
        });
        return this.requireSameReceipt(toVerifiedPayment(saved), input);
      })
      .finally(() => this.pending.delete(input.txHash));

    this.pending.set(input.txHash, verification);
    return verification;
  }

  private store(): PaymentStore {
    return this.storeOverride ?? getPaymentStore();
  }

  private validateInput(input: VerifiedPayment): void {
    if (!/^[0-9a-f]{64}$/i.test(input.txHash)) {
      throw new PaymentVerificationError(400, 'txHash debe ser un hash Stellar hexadecimal de 64 caracteres.');
    }
    if (!input.paperId || !input.signerPublicKey) {
      throw new PaymentVerificationError(400, 'Se requieren el artículo y la clave pública del firmante.');
    }
  }

  private requireSameReceipt(receipt: VerifiedPayment, input: VerifiedPayment): VerifiedPayment {
    if (receipt.paperId === input.paperId && receipt.signerPublicKey === input.signerPublicKey) {
      return receipt;
    }
    throw new PaymentVerificationError(409, 'Esta transacción ya fue usada para desbloquear otro artículo o firmante.');
  }

  /** Devuelve el monto pagado, en stroops, si la transacción cumple todo. */
  private async verifyOnHorizon(input: VerifiedPayment): Promise<string> {
    const transaction = await this.fetchJson<HorizonTransaction>(`/transactions/${input.txHash}`);
    if (transaction.successful !== true) {
      throw new PaymentVerificationError(402, 'La transacción no fue confirmada correctamente en Stellar.');
    }
    if (transaction.source_account !== input.signerPublicKey) {
      throw new PaymentVerificationError(402, 'El firmante no coincide con el origen de la transacción.');
    }
    this.requireRecent(transaction.created_at);

    const operations = await this.fetchJson<HorizonCollection<HorizonPaymentOperation>>(
      `/transactions/${input.txHash}/operations?limit=200&order=asc`,
    );
    const hasExactPayment = (operations._embedded?.records ?? []).some((operation) => (
      operation.type === 'payment' &&
      operation.from === input.signerPublicKey &&
      operation.to === config.stellarTreasuryPublicKey &&
      operation.asset_type === 'credit_alphanum4' &&
      operation.asset_code === 'USDC' &&
      operation.asset_issuer === USDC_TESTNET_ISSUER &&
      this.isExactPrice(operation.amount, input.amountStroops)
    ));

    if (!hasExactPayment) {
      const priceUsdc = (Number(input.amountStroops) / 10_000_000).toFixed(2);
      throw new PaymentVerificationError(402, `La transacción no contiene un pago exacto de ${priceUsdc} USDC a la tesorería.`);
    }
    return input.amountStroops;
  }

  private requireRecent(createdAt: string | undefined): void {
    const timestamp = Date.parse(createdAt ?? '');
    const maxAgeMilliseconds = config.paymentVerificationMaxAgeSeconds * 1000;
    const age = Date.now() - timestamp;
    if (!Number.isFinite(timestamp) || age < -60_000 || age > maxAgeMilliseconds) {
      throw new PaymentVerificationError(402, 'La transacción no está dentro del periodo de pago permitido.');
    }
  }

  private isExactPrice(amount: string | undefined, expectedStroops: string): boolean {
    const stroops = parseStroops(amount);
    return stroops !== null && stroops === BigInt(expectedStroops);
  }

  private async fetchJson<T>(path: string): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${config.horizonUrl}${path}`, { signal: AbortSignal.timeout(8000) });
    } catch {
      throw new PaymentVerificationError(502, 'No fue posible consultar Horizon (timeout o red).');
    }
    if (response.status === 404) {
      throw new PaymentVerificationError(402, 'No se encontró la transacción en Horizon.');
    }
    if (!response.ok) {
      throw new PaymentVerificationError(502, 'Horizon rechazó la consulta de verificación.');
    }
    try {
      return await response.json() as T;
    } catch {
      throw new PaymentVerificationError(502, 'Horizon devolvió una respuesta inválida.');
    }
  }
}

export const paymentVerificationService = new PaymentVerificationService();

function toVerifiedPayment(record: PaymentRecord): VerifiedPayment {
  return {
    txHash: record.txHash,
    paperId: record.paperId,
    signerPublicKey: record.payer,
    amountStroops: record.amountStroops,
  };
}
