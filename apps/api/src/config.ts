import { AUTH_HOME_DOMAIN, STELLAR_RPC_URL } from '@paperpay/shared';
import dotenv from 'dotenv';
import path from 'path';

// Cargar .env si existe
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export interface AppConfig {
  port: number;
  /** Interfaz donde escucha. Vacío: todas (comportamiento de siempre). En la VPS, 127.0.0.1. */
  host: string;
  nodeEnv: string;
  stellarTreasuryPublicKey: string;
  selfSettle: boolean;
  demoPayments: boolean;
  openZeppelinChannelsUrl: string;
  openZeppelinApiKey: string;
  horizonUrl: string;
  /** RPC de Soroban: simula y envía las llamadas al contrato de reparto. */
  rpcUrl: string;
  /**
   * Contrato de reparto 98/2 (#75). Vacío: se cobra con el pago directo a la
   * tesorería de siempre. Con valor, el 402 ofrece el contrato y la API lo liquida.
   */
  splitterContractId: string;
  /**
   * Llave secreta (S...) del servidor para firmar los retos SEP-10 del login de
   * autor (#77). Vacía: se genera una efímera al arrancar (solo para desarrollo;
   * los retos no sobreviven a un reinicio). En producción se fija una estable.
   */
  sep10ServerSecret: string;
  /** Dominio del servicio de autenticación SEP-10 (homeDomain/webAuthDomain). */
  authDomain: string;
  paymentVerificationMaxAgeSeconds: number;
  jwtSecret: string;
  corsOrigins: string[];
  /** Archivo SQLite del almacén durable (pagos). En pruebas, `:memory:`. */
  databasePath: string;
}

const defaultTreasuryKey = 'GB6X402TREASURYDEMOUNAM2026GOYAHACKPAPERPAYTESTNET';

export const config: AppConfig = {
  port: parseInt(process.env.PORT || '4000', 10),
  host: process.env.HOST?.trim() || '',
  nodeEnv: process.env.NODE_ENV || 'development',
  stellarTreasuryPublicKey: process.env.STELLAR_TREASURY_PUBLIC_KEY || defaultTreasuryKey,
  selfSettle: process.env.SELF_SETTLE === 'true',
  demoPayments: process.env.DEMO_PAYMENTS === 'true' && process.env.NODE_ENV !== 'production',
  openZeppelinChannelsUrl: process.env.OPENZEPPELIN_CHANNELS_URL || 'https://channels.openzeppelin.com/x402/testnet',
  openZeppelinApiKey: process.env.OPENZEPPELIN_API_KEY || 'demo_key',
  horizonUrl: process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org',
  rpcUrl: process.env.STELLAR_RPC_URL?.trim() || STELLAR_RPC_URL,
  splitterContractId: process.env.SPLITTER_CONTRACT_ID?.trim() || '',
  sep10ServerSecret: process.env.SEP10_SERVER_SECRET?.trim() || '',
  authDomain: process.env.AUTH_DOMAIN?.trim() || AUTH_HOME_DOMAIN,
  paymentVerificationMaxAgeSeconds: parseInt(process.env.PAYMENT_VERIFICATION_MAX_AGE_SECONDS || '300', 10),
  jwtSecret: process.env.JWT_SECRET || 'paperpay_hackathon_goya_2026_default_secret_key',
  corsOrigins: process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((s) => s.trim())
    : ['http://localhost:3000', 'http://localhost:4000', 'https://paperpay.vercel.app'],
  databasePath: process.env.DATABASE_PATH?.trim() ||
    (process.env.NODE_ENV === 'test' ? ':memory:' : path.resolve(process.cwd(), '.data/paperpay.db')),
};
