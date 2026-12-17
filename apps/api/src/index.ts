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

// Un contract ID mal copiado haría fallar cada pago; mejor no arrancar.
if (config.splitterContractId && !StrKey.isValidContract(config.splitterContractId)) {
  throw new Error('SPLITTER_CONTRACT_ID no es un contract ID de Stellar válido (C...).');
}

// Un secreto SEP-10 mal copiado rompería el login de autor; mejor no arrancar.
if (config.sep10ServerSecret && !StrKey.isValidEd25519SecretSeed(config.sep10ServerSecret)) {
  throw new Error('SEP10_SERVER_SECRET no es una llave secreta de Stellar válida (S...).');
}
if (config.nodeEnv === 'production' && !config.sep10ServerSecret) {
  throw new Error('Producción requiere SEP10_SERVER_SECRET para que la identidad del servidor de autenticación sea estable.');
}

// Abrir la base al arrancar: una ruta mal configurada falla aquí y no en el primer pago.
getDatabase();
// Sembrar los autores del piloto (idempotente); de aquí sale la wallet de cobro.
seedAuthors();

const { port, host } = config;
const onListening = () => {
  console.log(`PaperPay API escuchando en ${host || 'todas las interfaces'}:${port}; modo ${config.selfSettle ? 'SELF_SETTLE' : 'FACILITATOR'}${config.splitterContractId ? `; contrato de reparto ${config.splitterContractId}` : ''}.`);
};
export const server = host ? app.listen(port, host, onListening) : app.listen(port, onListening);
