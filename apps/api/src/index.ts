import app from './app';
import { config } from './config';
import { StrKey } from '@stellar/stellar-sdk';
import { getDatabase } from './store/database';
import { seedAuthors } from './store/authors.seed';

if (config.nodeEnv === 'production' &&
    (config.jwtSecret.length < 32 || !StrKey.isValidEd25519PublicKey(config.stellarTreasuryPublicKey) ||
     (!config.selfSettle && !process.env.OPENZEPPELIN_API_KEY))) {
  throw new Error('Producción requiere JWT_SECRET seguro, tesorería Stellar válida y API key del facilitador si aplica.');
}

// Abrir la base al arrancar: una ruta mal configurada falla aquí y no en el primer pago.
getDatabase();
// Sembrar los autores del piloto (idempotente); de aquí sale la wallet de cobro.
seedAuthors();

const { port, host } = config;
const onListening = () => {
  console.log(`PaperPay API escuchando en ${host || 'todas las interfaces'}:${port}; modo ${config.selfSettle ? 'SELF_SETTLE' : 'FACILITATOR'}.`);
};
export const server = host ? app.listen(port, host, onListening) : app.listen(port, onListening);
