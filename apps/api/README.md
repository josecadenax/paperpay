# API de PaperPay

API Express en el puerto 4000. Carga los 52 artículos ficticios de `data/papers.json` (el frontend usa una copia en `apps/web/src/mocks/papers.json` para el modo `mock`).

## Inicio

Desde la raíz del repositorio:

```bash
cp apps/api/.env.example apps/api/.env
pnpm dev:api
pnpm test
```

La ruta `/api/health` indica que el proceso responde; no comprueba Horizon ni el facilitador.

## Despliegue

La API corre en una VPS con systemd y Caddy, detrás de `https://paperpay-api.blockchains.tf`. Se despliega a mano con `scripts/deploy-vps.sh`; la guía de instalación, actualización y rollback está en [`deploy/vps/README.md`](../../deploy/vps/README.md). Las variables de producción viven en `/etc/paperpay/api.env` en la VPS, no en el repositorio.

`HOST` fija la interfaz donde escucha (vacío: todas). En la VPS la unit de systemd la fija en `127.0.0.1`.

El workflow `.github/workflows/ci-api.yml` corre `pnpm test` y compila en cada PR y en cada push a `main` que toque `apps/api`, `packages/shared` o las dependencias. No despliega.

## Contrato HTTP

| Solicitud | Respuesta |
| --- | --- |
| `GET /api/health` | `200`: estado, red, modo y dirección configurada |
| `GET /api/papers` | `200`: previews, sin `fullContentMarkdown`. Primero los artículos de autores que ya tienen PDF (`contentFormat: "pdf"`, el más reciente arriba), luego el catálogo del piloto (`contentFormat: "markdown"`) |
| `GET /api/papers/:id` sin credenciales | `402`: `{ preview }` y `payment-required` en Base64 JSON |
| `GET /api/papers/:id` con pago aceptado | `200`: `{ paper, accessToken, txHash }` y `payment-response` |
| `GET /api/papers/:id` con `Authorization: Bearer <jwt>` válido para ese artículo | `200`: `{ paper }` |
| `GET /api/papers/:id/pdf` con `Authorization: Bearer <jwt>` del pago de ese artículo | `200`: el PDF (`application/pdf`, `Cache-Control: private, no-store`). `401 ACCESS_REQUIRED` sin token, con el de otro artículo o con un token de autor; `404 PDF_NOT_FOUND` si el artículo no se entrega como PDF |
| `POST /api/papers/:id/verify` | Verifica un pago Pollar enviado previamente y devuelve `{ paper, accessToken, txHash }` |
| ID inexistente | `404`: `PAPER_NOT_FOUND` |

El requisito de pago declara `exact`, `stellar:testnet`, USDC SAC, `5000000` unidades de 7 decimales y la tesorería. `payment-signature` se decodifica como Base64 JSON (también acepta JSON directo). Una respuesta fallida devuelve `402 PAYMENT_FAILED`.

### Verificación Pollar por hash (v2)

Implementada y usada por el frontend en el flujo de Pollar.

Pollar firma y envía la transacción desde su propia wallet. Después, el frontend llama `POST /api/papers/:id/verify` con `{ txHash, signerPublicKey }` y la misma información en la cabecera `payment-signature` codificada como Base64 JSON:

```json
{
  "scheme": "exact",
  "network": "stellar:testnet",
  "txHash": "<hash Stellar de 64 caracteres>",
  "signerPublicKey": "G..."
}
```

La API consulta Horizon y exige que la transacción haya tenido éxito, sea reciente (300 segundos por defecto), pertenezca al firmante y contenga un pago exacto de 0.50 USDC Testnet a la tesorería configurada. Un mismo hash puede reintentarse para el mismo artículo y firmante, de modo que una respuesta de red perdida no obliga a pagar de nuevo; no puede desbloquear otro artículo.

Cada pago verificado se guarda en el almacén durable (ver abajo) con el hash como llave única, junto con la wallet, el artículo, el monto y el método. Un reinicio no lo borra: el mismo hash sigue dando acceso al mismo artículo y firmante, y sigue rechazado para otro artículo u otra wallet.

## Almacén durable

La API guarda los pagos en SQLite con `node:sqlite`, el módulo que trae Node (sin dependencias nuevas; pide Node 22.13 o superior). El archivo sale de `DATABASE_PATH`: por defecto `apps/api/.data/paperpay.db` en desarrollo y `:memory:` en las pruebas. La API lo abre al arrancar y aplica las migraciones pendientes (`src/store/database.ts`). Una migración publicada no se edita: los cambios van en una nueva al final.

Hoy guarda los pagos verificados por hash (Pollar) y los liquidados por x402 (Freighter). Es una sola instancia: para escalar a varias hace falta otro almacén.

## Autores y wallet de cobro

Cada artículo cobra a la wallet de su autor o editorial (el 98% del reparto). Esa wallet vive una sola vez en la tabla `authors` (`id`, `wallet`, `display_name`); el artículo la referencia por `authorId`, no la copia. La API resuelve la dirección y la expone como `publisherWallet` en la respuesta del artículo. Un artículo sin autor asignado cae a la tesorería por defecto, de modo que `publisherWallet` siempre trae una dirección válida.

Los autores del piloto se siembran al arrancar desde `data/authors.json`. La siembra solo inserta `id` que aún no existen: no pisa una wallet ya guardada (por ejemplo la que un autor fijó al entrar), así que un reinicio no revierte ese cambio. Las wallets de ese archivo son provisionales (apuntan a la tesorería) hasta tener las reales.

### Identidad del autor (SEP-10, #77)

El autor prueba que la wallet es suya con un reto SEP-10 y recibe una sesión aparte. La wallet es su identidad y su cuenta de cobro.

| Solicitud | Respuesta |
| --- | --- |
| `POST /api/authors/challenge` con `{ wallet }` | `200`: `{ transaction, networkPassphrase }` con el reto SEP-10 (XDR) que la wallet debe firmar |
| `POST /api/authors/session` con `{ transaction }` (reto firmado) | `200`: `{ token, wallet, authorId?, displayName? }` |

El reto no mueve fondos: es una transacción que la wallet firma (Freighter con `signTransaction`, Pollar con su firma de mensaje) para demostrar que tiene la llave. El servidor lo verifica con `WebAuth` del `stellar-sdk` (`buildChallengeTx` / `readChallengeTx` / `verifyChallengeTxSigners`), nada de criptografía a mano. El reto caduca pronto (300 s) para que una firma vieja no sirva después.

Antes de abrir la sesión, la API exige que la wallet tenga **trustline de USDC** (si no, el pago por contrato falla y el autor no cobra): responde `409 NO_TRUSTLINE` si falta. La sesión es un JWT con audiencia `author`, aparte del token de lectura: un token de autor nunca abre un artículo ni al revés.

El servidor firma los retos con `SEP10_SERVER_SECRET` (llave `S...`). En desarrollo, sin esa variable se usa una llave efímera por proceso (los retos no sobreviven a un reinicio); en producción es obligatoria y la API no arranca sin ella.

### Artículos del autor (E1/E4)

Rutas con sesión de autor: exigen `Authorization: Bearer <token>` con la audiencia `author`. Un token de lectura responde `401`. El contenido es un **PDF**; los metadatos van en JSON y el PDF se sube en un segundo paso.

| Solicitud | Respuesta |
| --- | --- |
| `POST /api/authors/articles` con los metadatos en JSON (título, autores, resumen, editorial, vista previa, referencias, `priceUsdc?`) | `201`: el artículo creado con `hasPdf: false`. El precio se acota al rango `[0.05, 2.00]`; ausente, el precio por defecto |
| `PUT /api/authors/articles/:id/pdf` con el PDF crudo (`Content-Type: application/pdf`, `?filename=` opcional) | `200`: el artículo con `hasPdf: true`. `404` si el artículo no existe, `403` si no es del autor, `400` si el cuerpo no es un PDF, `413` si pasa de 15 MB |
| `GET /api/authors/articles` | `200`: `{ articles }` del autor, del más reciente al más antiguo, cada uno con `hasPdf` |

El artículo se liga al autor por `author_id`; su wallet de cobro se resuelve desde la tabla `authors`, no se copia. En el primer alta, si la wallet del token aún no tiene fila de autor, se crea con esa wallet como identidad y cuenta de cobro: así el 98% le llega sin un paso aparte para "fijar la wallet". El PDF se guarda como BLOB en la misma base (lo cubre el mismo respaldo), con tope de 15 MB y validación de la firma `%PDF-`.

## Modos de liquidación

Por defecto la API intenta enviar la firma al URL configurado en `OPENZEPPELIN_CHANNELS_URL`. Exige una respuesta con `success: true` y un hash de 64 caracteres hexadecimales. **Ese contrato de integración no se ha probado con un pago real**; confirmar el formato y el endpoint del facilitador antes de usarlo.

`SELF_SETTLE=true` intenta enviar a Horizon un sobre de transacción clásica Stellar ya firmado. Comprueba que el origen coincida con `signerPublicKey` y que incluya un pago de al menos 0.50 USDC a la tesorería. No firma por el lector, no realiza una llamada Soroban y no asocia el pago criptográficamente con un artículo concreto.

El backend desplegado respondió `mode: SELF_SETTLE` el 25 de septiembre de 2026. La tesorería anunciada tenía 12 pagos confirmados de 0.50 USDC en Horizon; consulta [QA](../../docs/QA.md). Esto verifica transferencias reales en Testnet por la ruta compatible con el frontend Freighter, pero el ledger no demuestra por sí solo el desbloqueo de un artículo ni el reingreso con JWT. El lector paga la comisión de red en este modo.

### Pago por el contrato de reparto (#75)

Con `SPLITTER_CONTRACT_ID` configurado, el 402 agrega `extra.splitter` con el contrato y la `publisherWallet` del artículo, y el lector paga con una llamada a `pay(payer, paper_id, publisher, amount)` en vez de un pago directo. El contrato mueve el USDC del lector en la misma transacción: 98% a la editorial y 2% a la tesorería. Además emite el evento `paid` con el id del artículo, así que el pago queda ligado al artículo en la red.

**Antes de enviar,** la API comprueba que el sobre tenga una sola llamada, a `pay` de ese contrato, y que coincidan el lector firmante, el artículo, la editorial y el precio exacto. Si algo no coincide, no se envía nada.

**Después,** lo envía por el RPC de Soroban (`STELLAR_RPC_URL`) y confirma en Horizon dos cosas: que la transacción salió bien y que el contrato movió exactamente el precio, solo a la editorial y a la tesorería. Recién entonces entrega el artículo y guarda el pago en el almacén. Horizon se usa porque stellar-sdk 13 no lee la respuesta de `getTransaction` del protocolo actual de la red.

Sin `SPLITTER_CONTRACT_ID` todo sigue como antes. El pago directo a la tesorería se sigue aceptando en los dos casos, y Pollar no cambia.

`pnpm --filter @paperpay/api test:splitter` hace un pago real de punta a punta en Testnet contra una API levantada en el mismo proceso (ver el encabezado del script).

`DEMO_PAYMENTS=true` acepta las firmas de prueba `unsigned-demo-signature`, `mock_*` y `demo_*`, y emite un hash `mock_tx_*` y JWT sin transferir fondos. Funciona solo con `NODE_ENV` distinto de `production`. Déjalo en `false` salvo para una demo local. Sin este modo, una firma de prueba recibe `402`.

En producción son obligatorios un `JWT_SECRET` aleatorio de al menos 32 caracteres (no uses valores de ejemplo: el repositorio es público), una `STELLAR_TREASURY_PUBLIC_KEY` válida y `OPENZEPPELIN_API_KEY` si se usa el facilitador. El ejemplo de `.env` usa una clave de tesorería ficticia. `generate:treasury` crea y fondea una cuenta de Testnet con Friendbot, pero no obtiene USDC ni verifica pagos.

## Pruebas

`pnpm test` ejecuta 37 pruebas locales. Incluye validación simulada de respuestas de Horizon para el flujo Pollar, monto exacto e intento de reutilizar un hash; no prueba un pago externo. `pnpm --filter @paperpay/api test:testnet` verifica Friendbot, Horizon y el paywall de una API local, sin comprar artículos. `pnpm --filter @paperpay/api test:settle` usa una firma de prueba y solo puede desbloquear con `DEMO_PAYMENTS=true`.
