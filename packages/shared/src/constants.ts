export const STELLAR_NETWORK = 'stellar:testnet' as const;
export const STELLAR_NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';
export const STELLAR_HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const STELLAR_RPC_URL = 'https://soroban-testnet.stellar.org';

// USDC SAC Contract ID en Stellar Testnet (SEP-41)
export const USDC_TESTNET_CONTRACT = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';

// Issuer clásico de USDC en Stellar Testnet (Circle) — el que valida el backend en el pago clásico
export const USDC_TESTNET_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

// Monto por lectura: $0.50 USDC = 5,000,000 stroops (7 decimales)
export const DEFAULT_PAPER_PRICE_USDC = 0.50;
export const DEFAULT_PAPER_PRICE_STROOPS = '5000000';

// Rango permitido del precio por lectura (micropagos). E2 (#74).
// PaperPay es micropagos por diseño: el precio siempre vive en esta banda.
export const PAPER_PRICE_MIN_USDC = 0.05;
export const PAPER_PRICE_MAX_USDC = 2.00;

// Vigencia de acceso tras la compra
export const ACCESS_TOKEN_EXPIRATION_HOURS = 24;

// Identidad del autor (E5, #77): el autor prueba que la wallet es suya con un reto
// SEP-10 y recibe una sesión aparte. El token lleva otra audiencia que el de lectura,
// para que una sesión de autor nunca abra un artículo ni al revés.
export const AUTHOR_TOKEN_AUDIENCE = 'author' as const;
export const AUTHOR_SESSION_EXPIRATION_HOURS = 12;
// Dominio del servicio de autenticación (SEP-10 homeDomain/webAuthDomain).
export const AUTH_HOME_DOMAIN = 'paperpay.press';
// Vigencia del reto SEP-10: corto, para que una firma vieja no sirva después.
export const SEP10_CHALLENGE_TIMEOUT_SECONDS = 300;

// OpenZeppelin Facilitator en Testnet
export const OPENZEPPELIN_CHANNELS_TESTNET_URL = 'https://channels.openzeppelin.com/x402/testnet';

// Cabeceras HTTP estándar del protocolo x402
export const X402_HEADERS = {
  PAYMENT_REQUIRED: 'payment-required',
  PAYMENT_SIGNATURE: 'payment-signature',
  PAYMENT_RESPONSE: 'payment-response',
} as const;
