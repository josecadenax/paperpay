import { STELLAR_NETWORK } from './constants';

export interface PaperPreview {
  id: string;
  title: string;
  authors: string[];
  abstract: string;
  publishedDate: string;
  publisher: string;
  doi?: string;
  priceUsdc: number;
  previewSnippet: string;
  discipline?: string;
  /**
   * Dirección Stellar (G...) que cobra el 98% del artículo. La API la resuelve
   * desde el autor del artículo (tabla `authors`); no se guarda por artículo.
   * Si el artículo no tiene autor asignado aún, cae a la tesorería por defecto.
   */
  publisherWallet: string;
}

export interface PaperFull extends PaperPreview {
  fullContentMarkdown: string;
  pdfDownloadUrl?: string;
  references: string[];
  /** Autor dueño del artículo (referencia a la tabla `authors`). Interno. */
  authorId?: string;
}

export interface X402PaymentRequirement {
  scheme: 'exact';
  network: typeof STELLAR_NETWORK;
  asset: string;          // Contract address of USDC SAC
  amount: string;         // e.g. '5000000'
  payTo: string;          // Treasury public key
  maxTimeoutSeconds: number;
  extra?: {
    paperId: string;
    title: string;
    /**
     * Presente cuando la API cobra por el contrato de reparto (#75): el lector
     * firma `pay(payer, paperId, publisher, amount)` en vez de un pago directo.
     */
    splitter?: X402SplitterTerms;
  };
}

/** Contrato Soroban de reparto 98/2 y la wallet de la editorial que recibe el 98%. */
export interface X402SplitterTerms {
  /** Contract ID (C...) del contrato de reparto. */
  contractId: string;
  /** Wallet (G...) de la editorial o autor del artículo: `paper.publisherWallet`. */
  publisher: string;
}

export interface X402PaymentRequiredHeader {
  accepts: X402PaymentRequirement[];
}

export interface X402PaymentSignatureHeader {
  scheme: 'exact';
  network: typeof STELLAR_NETWORK;
  signature: string;      // Facilitador: autorización; SELF_SETTLE: sobre de transacción XDR
  signerPublicKey: string;// G...
}

// Pago ya enviado por una wallet custodial, como Pollar. El backend verifica el
// hash en Horizon antes de conceder el acceso.
export interface X402PaymentVerificationHeader {
  scheme: 'exact';
  network: typeof STELLAR_NETWORK;
  signerPublicKey: string;
  txHash: string;
}

export interface X402PaymentResponseHeader {
  success: boolean;
  txHash: string;
  settledAt: string;
}

export interface JWTAccessTokenClaims {
  sub: string;            // Public key del lector
  paperId: string;
  txHash: string;
  iat?: number;
  exp?: number;
}

export interface HealthCheckResponse {
  status: 'ok';
  network: typeof STELLAR_NETWORK;
  mode: 'FACILITATOR' | 'SELF_SETTLE';
  treasuryPublicKey: string;
  timestamp: string;
}

export interface ApiErrorResponse {
  error: string;
  message: string;
}
