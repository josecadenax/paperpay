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
  /**
   * Cómo se entrega el contenido después del pago: `markdown` (catálogo del
   * piloto, en `fullContentMarkdown`) o `pdf` (artículo subido por su autor, que
   * se descarga de `pdfDownloadUrl` con el token de acceso). Ausente = `markdown`.
   */
  contentFormat?: PaperContentFormat;
}

export type PaperContentFormat = 'markdown' | 'pdf';

export interface PaperFull extends PaperPreview {
  /** Texto completo en Markdown. Ausente en los artículos que se entregan como PDF. */
  fullContentMarkdown?: string;
  /**
   * Ruta de la API que entrega el PDF (`/api/papers/:id/pdf`). Pide el token de
   * acceso del pago en `Authorization: Bearer`; nunca va en la URL.
   */
  pdfDownloadUrl?: string;
  references: string[];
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

// Sesión del autor (E5, #77). Audiencia aparte del token de lectura: un token de
// autor nunca abre un artículo ni al revés. `sub` es la wallet que probó identidad.
export interface JWTAuthorTokenClaims {
  sub: string;            // Wallet (G...) del autor
  aud: 'author';
  iat?: number;
  exp?: number;
}

// Paso 1 del login del autor: pide un reto SEP-10 para la wallet.
export interface AuthorChallengeRequest {
  wallet: string;         // G...
}

export interface AuthorChallengeResponse {
  /** Transacción de reto SEP-10 (XDR base64) que la wallet debe firmar. No mueve fondos. */
  transaction: string;
  networkPassphrase: string;
}

// Paso 2: devuelve el reto ya firmado por la wallet.
export interface AuthorSessionRequest {
  /** Reto SEP-10 firmado por la wallet (XDR base64). */
  transaction: string;
}

export interface AuthorSessionResponse {
  /** Token de sesión del autor (JWT con audiencia `author`). */
  token: string;
  wallet: string;
  /** Id del autor en el catálogo, si esa wallet ya tiene artículos. */
  authorId?: string;
  displayName?: string;
}

// Alta de artículo por un autor con sesión (E1/E4): solo metadatos en JSON. El
// contenido (PDF) se sube en un segundo paso. La wallet de cobro no viaja aquí:
// es la del token de autor, y el artículo queda ligado a ella.
export interface CreateArticleRequest {
  title: string;
  /** Autores que firman el artículo (nombres visibles), no la identidad de la cuenta. */
  authors: string[];
  abstract: string;
  /** Nombre de la editorial o del autor como se muestra en el catálogo. */
  publisher: string;
  discipline?: string;
  doi?: string;
  previewSnippet: string;
  references: string[];
  /** Precio en USDC; se acota al rango permitido. Ausente: el precio por defecto. */
  priceUsdc?: number;
  /** Nombre visible de la cuenta del autor; si falta, se usa `publisher`. */
  authorDisplayName?: string;
}

// Edición de un artículo propio: solo metadatos y todos opcionales (el PDF se
// reemplaza por su propia ruta). Un campo ausente no se toca; `discipline` o `doi`
// en blanco se borran. No se puede cambiar el autor dueño ni la fecha de alta.
export interface UpdateArticleRequest {
  title?: string;
  authors?: string[];
  abstract?: string;
  publisher?: string;
  discipline?: string;
  doi?: string;
  previewSnippet?: string;
  references?: string[];
  priceUsdc?: number;
}

// Artículo propio tal como lo ve su autor en el panel. No incluye la wallet de
// cobro (es la suya) ni los bytes del PDF.
export interface AuthorArticle {
  id: string;
  title: string;
  authors: string[];
  abstract: string;
  publisher: string;
  discipline?: string;
  doi?: string;
  previewSnippet: string;
  references: string[];
  priceUsdc: number;
  /** Nombre del PDF subido, si ya se subió. */
  pdfFilename?: string;
  /** Si el artículo ya tiene su PDF (está listo para publicarse). */
  hasPdf: boolean;
  createdAt: string;
}

export interface AuthorArticlesResponse {
  articles: AuthorArticle[];
}

// Ventas y ganancias del autor con sesión (#92). Los montos van en stroops de
// USDC (7 decimales) como texto, para sumarlos y compararlos sin `number`.
export interface AuthorEarningsTotals {
  /** Pagos que desbloquearon un artículo. */
  sales: number;
  /** Lo que pagaron los lectores. */
  grossStroops: string;
  /**
   * Lo que la red le entregó a la wallet del autor. No es un 98% calculado: un
   * pago que no pasó por el contrato de reparto cuenta como venta con neto 0.
   */
  netStroops: string;
}

export interface AuthorArticleEarnings extends AuthorEarningsTotals {
  articleId: string;
  title: string;
}

/** Una venta: el pago de un lector ligado al artículo que desbloqueó. */
export interface AuthorSale {
  articleId: string;
  title: string;
  amountStroops: string;
  netStroops: string;
  createdAt: string;
  /** Hash de la transacción en Stellar; se puede comprobar en el explorador. */
  txHash: string;
}

/** Una venta en el historial: suma cómo llegó el pago. */
export interface AuthorSaleDetail extends AuthorSale {
  /** `x402`: la API liquidó el pago (Freighter). `pollar`: se verificó por su hash. */
  method: 'pollar' | 'x402';
}

/** Una página del historial de ventas del autor, la venta más reciente primero. */
export interface AuthorSalesPage {
  /** Ventas del autor en total, para saber si quedan más páginas. */
  total: number;
  limit: number;
  offset: number;
  sales: AuthorSaleDetail[];
}

export interface AuthorEarnings {
  totals: AuthorEarningsTotals;
  /** Una fila por artículo que el autor tiene hoy, también los que no han vendido. */
  byArticle: AuthorArticleEarnings[];
  /** Las ventas más recientes, la última primero. */
  recent: AuthorSale[];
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
