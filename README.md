<p align="center"><img src="apps/web/public/brand/paperpay-logo.svg" alt="PaperPay" height="56"></p>

# PaperPay

Paywall para artículos científicos: el lector paga un micropago en USDC sobre Stellar y desbloquea el artículo, sin crear cuenta ni usar tarjeta. Proyecto del track Stellar de Goya Hack 2026, construido con Next.js, Express y Stellar **Testnet**.

- **Sitio:** [paperpay.press](https://paperpay.press/)
- **Versión:** 2.0.0 (v1: Freighter · v2: Pollar con login social)

El catálogo contiene **52 artículos ficticios de demostración** en 10 disciplinas; sus autores, DOI, resultados y cifras no son publicaciones reales. El precio de 0.50 USDC y el reparto 98% editorial / 2% PaperPay son propuestas iniciales.

## Estado actual

| Componente | Estado |
| --- | --- |
| Catálogo, vista previa y respuesta HTTP 402 | Implementado. El texto completo solo sale del servidor tras el pago. |
| Pago con **Freighter** (v1) | Implementado. Si la API tiene el contrato de reparto (`SPLITTER_CONTRACT_ID`), el navegador firma `pay` del contrato: 98% a la editorial, 2% a la tesorería y el evento `paid` con el artículo, en una transacción. Sin contrato, firma un pago clásico de USDC a la tesorería. En los dos casos la API lo envía a la red (`SELF_SETTLE`). |
| Pago con **Pollar** (v2) | Implementado. Login con Google o email; Pollar firma y envía el pago y la API lo verifica por hash en Horizon (`POST /api/papers/:id/verify`). Requiere la publishable key de Pollar. |
| Selector de wallet | Implementado. Con la key de Pollar configurada, el paywall ofrece Pollar y Freighter. |
| Acceso tras el pago | JWT de 24 horas por artículo, guardado en el navegador. El catálogo marca los artículos con acceso vigente. |
| Identidad y panel de autor (`/author`) | El autor prueba que la wallet es suya firmando un reto SEP-10 (no mueve fondos ni toca la red); la API abre una sesión con token propio (`aud:"author"`) tras comprobar la trustline de USDC de la wallet de cobro. El panel muestra esa wallet y los artículos del autor; desde ahí publica (`/author/publish`), sube el PDF que falte, edita los metadatos y borra artículos. El panel muestra también sus ganancias: lo cobrado y lo recibido en total, por artículo y las últimas ventas con enlace al explorador, con «Ver más» para paginarlas y «Descargar CSV» para bajar el historial completo. |
| Artículos de autores en PDF | El autor sube metadatos y su PDF (#87). Cuando ya tiene PDF, el artículo entra al catálogo público; el lector paga por el contrato con la wallet del autor como editorial (98% al autor) y, con el token de su pago, abre o descarga el PDF desde la página del artículo. El autor publica desde el formulario web (`/author/publish`). |
| Pagos simulados (`mock`) | Disponibles para demos locales; no mueven fondos. |
| Facilitador OpenZeppelin | Integración presente, sin liquidación real verificada. |
| Contrato Soroban de reparto | Desplegado en testnet (`contracts/`, 15-dic): reparte 98/2 en la misma transacción y emite el evento `paid` con el artículo. La API lo ofrece en el `402` cuando tiene `SPLITTER_CONTRACT_ID` y la web paga por él con Freighter (#84); con Pollar el pago sigue siendo directo a la tesorería. |

Las cabeceras `payment-required`, `payment-signature` y `payment-response` siguen el esquema de x402, pero el payload es propio y el proyecto no usa los paquetes oficiales de x402: no debe presentarse como interoperabilidad certificada con x402. El estado comprobado y sus límites están en [docs/QA.md](docs/QA.md).

## Despliegue

| Parte | Dónde | Cómo |
| --- | --- | --- |
| Frontend | Vercel ([paperpay.press](https://paperpay.press/)) | Workflow `deploy-web-vercel.yml` en cada push a `main` que toque `apps/web`, `packages/shared` o dependencias. Los PR generan preview. |
| API | VPS con systemd + Caddy ([paperpay-api.blockchains.tf](https://paperpay-api.blockchains.tf/api/health)), hosting interino | Manual con `scripts/deploy-vps.sh`: corre las pruebas, sube el release y vuelve al anterior si `/api/health` falla. Guía en [deploy/vps/README.md](deploy/vps/README.md). El despliegue automático está pendiente (#71). |

El workflow `ci-api.yml` corre las pruebas y compila la API en cada PR y en cada push a `main` que toque `apps/api`, `packages/shared` o dependencias. El de Vercel usa el secreto `VERCEL_TOKEN`; los IDs de proyecto que aparecen en él no son secretos.

## Requisitos y arranque local

Node.js 20 o superior y pnpm 9 o superior (CI usa Node 22 y pnpm 10).

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local
pnpm dev:web
```

Abre `http://localhost:3000`. El `.env.example` del frontend apunta a la API desplegada con Freighter. Para una demo local sin backend ni wallet, usa `NEXT_PUBLIC_DATA_SOURCE=mock` y `NEXT_PUBLIC_WALLET=mock`: el catálogo y el desbloqueo funcionan en el navegador sin mover fondos.

Para levantar la API local:

```bash
cp apps/api/.env.example apps/api/.env
pnpm dev:api
curl http://localhost:4000/api/health
curl -i http://localhost:4000/api/papers/autonomous-ai-micropayments
```

`GET /api/papers/:id` responde `402` con la vista previa y la cabecera `payment-required`. Para conectar el frontend a esta API, usa `API_PROXY_TARGET=http://localhost:4000` en `apps/web/.env.local` y reinicia Next. Los detalles de cada modo están en los README de [la API](apps/api/README.md) y [el frontend](apps/web/README.md).

## Verificación

```bash
pnpm test                               # 37 pruebas de la API
pnpm build:shared && pnpm build:api
pnpm --filter @paperpay/web typecheck
pnpm build
```

Las pruebas cubren el catálogo, el 402, JWT, el modo demo y la verificación por hash con respuestas de Horizon simuladas. No ejecutan un pago real. `pnpm --filter @paperpay/api test:testnet` comprueba Friendbot, Horizon y el 402 contra una API local, también sin pagar.

## Seguridad y configuración de producción

La API se niega a arrancar en `NODE_ENV=production` sin un `JWT_SECRET` de al menos 32 caracteres, una `STELLAR_TREASURY_PUBLIC_KEY` válida y, si no usa `SELF_SETTLE`, una `OPENZEPPELIN_API_KEY`. Genera el `JWT_SECRET` de forma aleatoria; los valores de los archivos de ejemplo y de la historia del repositorio son públicos y no deben usarse. La clave de tesorería de ejemplo no es una cuenta real. `DEMO_PAYMENTS` se desactiva siempre en producción.

Los pagos verificados se guardan en un almacén SQLite (`DATABASE_PATH`) con el hash como llave única: un reinicio no los borra y un hash no sirve para otro artículo ni otra wallet. Funciona con una sola instancia de la API.

## Documentación

- [API](apps/api/README.md): variables, endpoints y modos de liquidación.
- [Frontend](apps/web/README.md): modos de datos y de wallet, Pollar y acceso de autor.
- [QA](docs/QA.md): qué está comprobado y qué falta.
- [Resumen ejecutivo](docs/RESUMEN_EJECUTIVO.md), [plan](docs/PLAN.md), [flujo de usuario](docs/FLUJO_USUARIO.md), [PRD](docs/PRD_BACKEND.md), [TDD](docs/TDD_BACKEND.md) y [panorama competitivo](<docs/PaperPay  panorama competitivo DeSci, Web3 y micropagos científicos.md>): documentos de planeación del 23 y 24 de septiembre. Describen la intención original; cada uno indica al inicio en qué difiere de lo implementado.

No hay licencia definida para este repositorio: el código es público, pero sin una licencia no se concede permiso de reutilización.
