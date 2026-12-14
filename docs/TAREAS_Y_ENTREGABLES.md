# PaperPay · Tareas y entregables (Instaward December)

> Documento vivo. Conecta las tareas del tablero "PaperPay Instaward December" con los entregables del SOW y con el estado real del código. Si una decisión cambia, se edita aquí en el mismo PR que la implementa.

El trabajo se divide en dos tracks: **lector** (Fernando) y **editorial/autores** (José Luis), más **infraestructura**. Cada historia es un issue en el tablero.

---

## 1. Entregables del SOW

El SOW del Instaward compromete tres entregables en 30 días:

| # | Entregable | En una línea |
|---|---|---|
| **D1** | Reparto on-chain 98/2 | Un contrato Soroban reparte 0.49 a la editorial y 0.01 a PaperPay en la misma transacción, verificable en la red. |
| **D2** | Pago ligado al artículo + registro durable | El pago identifica el artículo y se guarda en un almacén persistente con uso único; no se pierde al reiniciar ni se reutiliza. |
| **D3** | Mainnet + piloto con contenido real | Desplegar el cobro en Mainnet y correr un piloto con papers de **autores conocidos que son dueños de su propio trabajo** (derechos propios), sin los 52 artículos ficticios. El autor tiene los derechos, autoriza el cobro y recibe el 98%: evita cobrar por contenido ajeno. |

---

## 2. Los dos tracks y sus issues

### Track lector (Fernando)

| Issue | Historia | Entregable |
|---|---|---|
| #64 | L1 · Conectar wallet como identidad | base UX |
| #65 | L2 · Pago que identifica el artículo (memo) | no requerido (ambas wallets van por contrato) |
| #66 | L3 · Registro durable y uso único | D2 |
| #67 | L4 · Acceso permanente ("pagas una vez") | D2 |
| #68 | L5 · Recuperar un pago a medias | D2 |
| #69 | L6 · Mensajes de error claros | base UX |
| #70 | L7 · Pago desde el celular (investigación) | base UX |

### Track editorial / autores (José Luis)

| Issue | Historia | Entregable |
|---|---|---|
| #73 | E1 · Publicar un artículo | base + D3 |
| #74 | E2 · Precio por artículo | base |
| #75 | E3 · Reparto on-chain 98/2 | **D1** |
| #76 | E4 · Panel de ingresos por artículo | D2 (atribución) |
| #77 | E5 · Identidad de la editorial o autor | base |
| #78 | E6 · Contenido de autores dueños de su propio trabajo | **D3** |

### Infraestructura

| Issue | Tarea | Estado |
|---|---|---|
| #63 | Apuntar la web al backend de la VPS | **hecho** (2026-12-09) |
| #72 | Kit de despliegue en la VPS + CI de la API | aprobado, por mergear |
| #71 | CI/CD automático del backend en la VPS | pendiente (fase 2) |

---

## 3. Mapa: entregables ↔ tareas

```mermaid
flowchart LR
  D1["D1 · Reparto on-chain"]
  D2["D2 · Registro durable"]
  D3["D3 · Mainnet + piloto"]

  D1 --> E3["E3 #75"]
  D2 --> L3["L3 #66"]
  D2 --> L4["L4 #67"]
  D2 --> L5["L5 #68"]
  D2 --> E4["E4 #76"]
  D3 --> E6["E6 #78"]
  D3 --> INFRA["Despliegue + #71"]
```

El track editorial aporta el reparto (D1) y la atribución de ingresos (parte de D2). El track lector aporta el registro durable (D2). D3 (Mainnet y piloto) se apoya en ambos y en infraestructura.

---

## 4. Grafo de dependencias entre tareas

```mermaid
flowchart TD
  subgraph EDIT["Editorial · José Luis"]
    E5["E5 #77 Identidad"]
    E1["E1 #73 Publicar"]
    E2["E2 #74 Precio por artículo"]
    E3["E3 #75 Integrar reparto"]
    E4["E4 #76 Panel de ingresos"]
    E6["E6 #78 Contenido licenciado"]
  end
  subgraph READ["Lector · Fernando"]
    L1["L1 #64 Conectar wallet"]
    L3["L3 #66 Registro durable"]
    L4["L4 #67 Acceso permanente"]
    L5["L5 #68 Recuperar pago"]
  end
  SPL["Contrato splitter · Fernando · D1"]

  E5 --> E1 --> E2
  E1 --> E3
  E1 --> E6
  SPL --> E3
  SPL --> L3
  L3 --> L4
  L3 --> L5
  L3 --> E4
  E1 --> E4
```

Lecturas del grafo:
- **E5 es la base** del track editorial; no depende de nada.
- **El contrato `splitter`** (ya implementado por Fer) alimenta E3 (reparto) y el registro durable L3, que indexa sus eventos.
- **L3 (registro durable) es la base** del lado lector para D2: L4, L5 y la atribución de E4 se apoyan en ella.
- **E4 (panel de ingresos) depende de ambos tracks:** el registro durable (L3) y el dueño del artículo (E1).

---

## 5. Flujo de pago y reparto: hoy vs objetivo

### Hoy

```mermaid
flowchart LR
  R["Lector"] -->|"0.50 USDC"| T["Tesorería única (GAB2NX…)"]
  T -.->|"98/2 solo visual"| P["Panel editorial (estimación desde Horizon)"]
```

Hoy el pago va completo a una sola tesorería, el reparto 98/2 es un cálculo visual (no on-chain) y el panel estima ingresos leyendo Horizon, sin saber qué artículo se leyó.

### Objetivo (decisión tomada)

```mermaid
flowchart LR
  R["Lector (Freighter o Pollar)"] -->|"invoca pay(payer, paper_id, publisher, amount)"| C["Contrato splitter"]
  C -->|"0.49 USDC"| ED["Wallet de la editorial"]
  C -->|"0.01 USDC"| PP["Wallet PaperPay"]
  C -.->|"evento paid (payer, paper_id)"| DB["Registro durable de la API (#66) indexa eventos"]
  DB --> PANEL["Panel editorial por artículo (#76)"]
```

El lector (con Freighter o Pollar) invoca el contrato, que reparte el pago en la misma transacción y emite el evento `paid`. La API indexa esos eventos en un registro durable, que da acceso, uso único y alimenta el panel por artículo.

---

## 6. Decisión tomada: contrato splitter + eventos (2026-12-10)

Cerrada entre los dos. Se eligió una **mezcla con el contrato `splitter` de Fernando como base** (ya implementado y probado, no-custodio), en vez de construir desde cero el diseño `paperpay_market` (#54):

- **D1 (reparto):** se usa el `splitter` (`contracts/splitter`), desplegado en testnet. No se reescribe.
- **D2 (pago ligado + durable):** el registro durable de la API (#66) **indexa los eventos `paid`** del contrato (`payer`, `paper_id`); de ahí salen el acceso, el uso único y la idempotencia. El **memo (#65) ya no es necesario**: ambas wallets pagan invocando el contrato y el artículo viaja en el evento `paid`.
- **Incrementos desde `paperpay_market` (#54):** precio por artículo (E2) y dirección de cobro por editorial, que la API le pasa a `pay(payer, paper_id, publisher, amount)`. El registro y `has_access` on-chain quedan como **v2** si da tiempo.
- **Ruta de wallet del piloto:** **las dos wallets invocan el contrato**. Freighter firma la invocación; Pollar la hace con `runTx('invoke_contract', ...)` (verificado en el SDK `@pollar/core` v0.11.3: `invoke_contract` es operación de primera clase, con `contractId`, `method` y `args` tipados). Se descarta la ruta clásica + memo. x402 estándar transfiere a `payTo` y no llama al contrato, así que queda aparte o se pospone.
- **A probar en testnet (no bloquea):** el `require_auth` anidado del `transfer` del SAC de USDC desde Pollar, y que el patrocinio de fees de Pollar (o XLM precargado) cubra una invocación Soroban (ojo con el `TX_INSUFFICIENT_FEE` que salió en v2).

Nota: tanto el evento como un registro on-chain publican `payer + artículo`. Si más adelante importa la privacidad del lector, se revisa.

---

## 7. Estado actual verificado del código

- **Precio por artículo (E2):** implementado en el PR #79 (rama `feat/precio-por-articulo-74`, en revisión). El backend cobra y verifica el `priceUsdc` de cada artículo, acotado a la banda de micropago **[0.05, 2.00] USDC** (default 0.50 si falta o es inválido). Solo backend + `shared`; la web ya usa el `amount` del header `payment-required`. Los 52 artículos siguen en 0.50, así que lo visible no cambia hasta que un autor fije otro precio (E1).
- **Reparto on-chain / Soroban:** contrato `splitter` **implementado y probado por Fernando** (rama `contracts/splitter-from-fork`, 11 pruebas), **sin desplegar ni conectar** todavía (E3/#75).
- **Pagos verificados:** viven en memoria; un reinicio los borra (#56, ahora #66).
- **Panel editorial:** `apps/web/src/services/editorial.ts` lee pagos entrantes a la tesorería en Horizon y estima el 98/2; no atribuye por artículo.
- **Tesorería:** una sola cuenta (`GAB2NX…CWRV`); no hay dirección de cobro por editorial.
- **Red:** todo testnet.

---

## 8. Orden de trabajo sugerido

1. **Decisión del contrato:** cerrada (sección 6): `splitter` de Fer + eventos indexados por #66.
2. **Base en paralelo, sin bloqueo:** E2 (precio por artículo) y E5 (identidad) del lado editorial; L1 y L6 del lado lector.
3. **Columna vertebral:** L3 (#66, registro durable que indexa los eventos del contrato), que habilita L4, L5 y la atribución de E4.
4. **Entregables fuertes:** E3 (desplegar e integrar el `splitter`, D1); E4 (panel por artículo) sobre L3.
5. **D3 al final:** autores dueños de su trabajo (1 ya conseguido por Fernando, 2 por José Luis), su autorización, publicar sus papers (E1/E6) y Mainnet, apoyados en #71.

---

## 9. Referencia: endpoints de la API y despliegue

### Endpoints

La API es un servidor Express con cuatro endpoints, todos bajo `/api`. En producción viven en `https://paperpay-api.blockchains.tf`; la web los llama como `/api/*` y Vercel los reenvía al VPS vía `API_PROXY_TARGET`.

| Método y ruta | Qué hace | Pago |
|---|---|---|
| `GET /api/health` | Estado de la API: red (testnet), modo (SELF_SETTLE) y tesorería. | no |
| `GET /api/papers` | Catálogo: lista de artículos con título, autores, disciplina, precio y vista previa. | no |
| `GET /api/papers/:id` | Un artículo, con tres caminos (abajo). | depende |
| `POST /api/papers/:id/verify` | Verify-by-hash (camino Pollar): recibe `{ txHash, signerPublicKey }`, verifica en Horizon y emite el JWT. Responde `{ paper, accessToken, txHash }`. | sí |

Los tres caminos de `GET /api/papers/:id`:
1. Con JWT válido (`Authorization: Bearer …`, ya pagado): 200 con el contenido completo.
2. Con cabecera `payment-signature` (camino Freighter / x402): liquida el pago, emite el JWT y responde el artículo.
3. Sin nada: 402 Payment Required con la cabecera `payment-required` (el paywall). Es lo que ve la web antes de pagar.

Hay dos rutas de pago: Freighter por la cabecera en `GET :id`, y Pollar por `POST :id/verify`.

### Despliegue

- **Web (Next.js):** Vercel (`paperpay.press`). Proxea `/api/*` al VPS vía `API_PROXY_TARGET`.
- **API (Express):** VPS de Fernando, en `https://paperpay-api.blockchains.tf`. Un VPS es una máquina virtual rentada en internet, siempre encendida, con su propio sistema e IP pública.
  - La API corre como servicio **systemd** escuchando en `127.0.0.1:8110`.
  - **Caddy** va enfrente como reverse proxy y resuelve el HTTPS (certificado por DNS de Cloudflare); **Cloudflare** proxea el dominio.
  - Variables de producción en `/etc/paperpay/api.env` (fuera del repo). Deploy manual con `scripts/deploy-vps.sh`.
  - Se migró desde Railway (daba 404, issue #63) a este VPS como hogar estable del backend.

---

## 10. Plan detallado: E5 · Identidad del autor (#77)

**Meta:** un autor entra con Pollar o Freighter y demuestra que la wallet es suya **firmando un reto** (sin mover fondos); con eso se abre su sesión de autor, ligada a sus artículos y a su cuenta de cobro. Decisión: **reto completo desde el piloto** (no "conectar y confiar"), para que nadie publique en nombre de otro ni vea su panel.

### Por qué el reto (y en qué difiere del lector)

- El **lector** firma un **pago**; la prueba es "¿llegó el dinero?". No necesita identidad.
- El **autor** no paga: necesita probar **propiedad** de la wallet *antes* de publicar y cobrar.
- Una dirección de wallet es pública (como un número de cuenta); teclearla no prueba nada. Firmar un reto aleatorio con la llave privada sí: solo el dueño puede producir esa firma (como meter el NIP).

### Las tres piezas

1. **Conectar wallet** (Pollar/Freighter): ya existe del lado del lector (L1/#64); se reutiliza.
2. **Probar propiedad (reto):**
   - `POST /api/authors/challenge` → devuelve un reto (nonce con caducidad, atado a la wallet).
   - La wallet firma el reto. Verificado en el SDK: Pollar soporta `signStellarMessage` y SEP-10 nativo (`/auth/wallet/challenge`); Freighter firma retos SEP-10 estándar.
   - `POST /api/authors/session` → verifica la firma con `stellar-sdk` → emite **JWT de autor** y hace *upsert* del autor en el almacén durable.
3. **Almacén de autores:** hoy no existe (el catálogo es estático). Se cruza con el #66 de Fernando (almacén durable de pagos).

### Frontend

- Pantalla de inicio de autor (la del mockup): botones Pollar / Freighter.
- Estado de sesión en el encabezado ("Autor: GDTA…") y guardas para las vistas de autor (panel, publicar).

### Qué desbloquea

E1 (publicar: necesita identidad + almacén), E4 (panel por autor) y la cuenta de cobro de E3 (= la wallet del autor).

### Puntos a cerrar con Fernando (coordinación)

1. **Almacén durable (lo más importante):** ¿uno solo (pagos + autores + artículos), con Fer dueño de la infra, o separado? ¿Tecnología (SQLite, Postgres, archivo)?
2. **Wallet del lector:** reutilizar su connect + helpers de firma de L1/#64 para no reimplementar.
3. **Mecanismo del reto:** SEP-10 (reto como tx contrafirmada) vs mensaje firmado (`signStellarMessage`); alinear con el flujo del lector.
4. **Sesión:** extender el `jwtService` actual (tokens por-artículo) con un claim de rol "autor", o token aparte.
5. **Identidad = wallet:** una misma puede ser lector y autor; "autor" es solo si ya publicó.
