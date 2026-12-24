# Estado de QA

## Historial de ventas en el panel: paginado y descarga CSV (E4), 24 de diciembre de 2026

El panel del autor (`/author`) ahora arma «Últimas ventas» sobre el endpoint paginado `GET /api/authors/earnings/sales` (#95), no sobre las 10 del resumen. Trae la primera página (10 ventas) y un botón «Ver más» agrega la siguiente; muestra «N de total». Un botón «Descargar CSV» recorre todas las páginas (de a 200) y baja el historial completo como CSV (fecha, artículo, bruto, neto, método, hash y la URL del explorador). Al recorrer con `offset` se quitan repetidos por `txHash`, por si entra una venta nueva a mitad del recorrido. Los montos, tanto en el panel como en el CSV, se muestran con la precisión exacta de la red desde el texto del entero de stroops (sin `number`, sin redondear): «0.735», no «0.74». Así la cifra del panel coincide al decimal con el explorador, que es lo que pidió la revisión de #94 para el entregable 2; el panel deja dos decimales como mínimo (0.50, 1.00).

**Comprobado (a mano, la web no tiene pruebas automáticas):**

- En local contra la API con 13 ventas sembradas (una a 0.735, dos verificadas por hash con neto 0): la lista muestra 10 y «10 de 13», «Ver más» completa a «13 de 13» y oculta el botón, los netos salen 0.735 y 0.00 según el caso (resumen: cobrado 9.735, recibido 8.0703), y los enlaces del explorador apuntan a la transacción.
- La descarga: un CSV con encabezado y las 13 filas, montos exactos (`0.735`, `0.7203`, `0` en las verificadas), método «liquidado»/«verificado», el hash completo y la URL del explorador; sin repetidos.
- Capturas de móvil (390 px) y escritorio en el PR; sin scroll horizontal, sin errores de consola. `typecheck` y `build` de la web en verde.

**No comprobado:**

- Contra la API desplegada con ventas reales por el contrato: queda para la prueba de punta a punta con Freighter.

## Historial de ventas del autor por páginas en la API, 23 de diciembre de 2026

Endpoint nuevo `GET /api/authors/earnings/sales?limit=&offset=`, con sesión de autor. Devuelve una página de ventas, la más reciente primero, y `total` para saber si quedan más. Cada venta trae artículo, título, bruto (`amountStroops`), neto (`netStroops`), método, fecha y hash; la wallet del lector no sale. `limit` va de 1 a 200 (50 si no se manda) y `offset` empieza en 0. El tipo `AuthorSalesPage` está en `packages/shared`.

Cuenta las mismas ventas que `GET /api/authors/earnings`, que no cambia: el resumen sigue trayendo solo las 10 más recientes. Sirve para el "ver más" del panel y para armar una descarga recorriendo las páginas.

**Comprobado:**

- API: `pnpm test` en verde (166/166). Pruebas nuevas: recorrer 13 ventas de a 5 sin repetir ni saltar ninguna y en el mismo orden que la lista completa, ventas de otro autor fuera, página vacía pasado el final con su `total`, método y neto de un pago verificado por hash, `401` sin sesión o con token de lectura, y `400` con `limit` u `offset` que no son enteros en rango (cero, negativos, decimales, texto, repetidos).
- `typecheck` y `build` de API y web en verde.

**No comprobado:**

- El endpoint contra la API desplegada.
- La web todavía no lo usa; el "ver más" y la descarga son un cambio aparte.

**A tener en cuenta:**

- Con `offset`, si entra una venta nueva mientras se recorren las páginas, la siguiente página repite la última venta de la anterior. Quien arme una descarga puede quitar repetidos por `txHash`.

## Panel de ganancias del autor en la web (E4), 23 de diciembre de 2026

El panel del autor (`/author`) muestra lo que lleva cobrado, sobre el endpoint `GET /api/authors/earnings` (#92). Tres piezas: un resumen arriba (ventas, cobrado y recibido), una línea por artículo en su tarjeta (ventas, cobrado y recibido de ese artículo, o "Sin ventas todavía") y una sección "Últimas ventas" con las 10 más recientes, cada una con su monto neto, fecha y enlace al explorador. Los montos llegan en stroops (texto) y se muestran con la precisión exacta de la red desde ese texto (sin `number`, sin redondear), con dos decimales como mínimo: una venta de 0.735 sale "0.735", no "0.73". Las ganancias son secundarias: si el endpoint falla (fuera de un token caducado) se deja la lista de artículos intacta y no se muestra el bloque de ingresos. Se recargan tras subir un PDF o borrar un artículo.

**Comprobado (a mano, la web no tiene pruebas automáticas):**

- Flujo completo en local contra la API con ventas sembradas: el resumen, la línea por artículo y "Últimas ventas" muestran los montos correctos (3 ventas de 0.75: bruto 2.25, neto 2.205), un artículo sin ventas sale como "Sin ventas todavía" y los enlaces del explorador apuntan a la transacción.
- Capturas de móvil (390 px) y escritorio en el PR; sin scroll horizontal, sin errores de consola.
- `typecheck` y `build` de la web en verde.

**No comprobado:**

- Contra la API desplegada con un pago real por el contrato: queda para la prueba de punta a punta con Freighter.

## Ventas y ganancias del autor en la API (#92), 22 de diciembre de 2026

Endpoint nuevo `GET /api/authors/earnings`, con sesión de autor. Devuelve los totales, una fila por artículo y las 10 ventas más recientes con su hash. Cuenta solo los pagos ligados a un artículo que el autor tiene hoy. Los montos van en stroops como texto y se suman con `bigint`. El tipo `AuthorEarnings` está en `packages/shared`.

El neto no es un 98% calculado: es lo que Horizon reporta que recibió la wallet de la editorial al liquidar por el contrato de reparto. Se guarda en la columna nueva `payments.publisher_stroops` (migración 4). Un pago que no pasa por el contrato (verificado por hash o x402 directo) cuenta como venta y como bruto, con neto 0.

**Comprobado:**

- API: `pnpm test` en verde (159/159). Pruebas nuevas: varios pagos al mismo artículo, pagos a artículos de otro autor y del catálogo del piloto (no se mezclan), pago sin reparto (neto 0), montos mayores que 2^53, límite de ventas recientes, `401` sin sesión o con token de lectura, y todo en cero para una wallet sin artículos.
- La liquidación por contrato devuelve lo que recibió la editorial según la red, también cuando el reparto no es el 98% exacto, y el controlador lo guarda con el pago.
- Migración 4 sobre una base en versión 3 con un pago guardado (archivo temporal): queda en versión 4, el pago se conserva con `publisher_stroops` nulo y se crea el índice `payments_by_paper`.
- `typecheck` y `build` de API y web en verde.

**No comprobado:**

- El endpoint contra la API desplegada: la migración 4 no se ha aplicado en la VPS.
- Un pago real por el contrato en testnet después de este cambio, para ver `publisher_stroops` con un hash de la red.
- El consumo del endpoint desde la web se cubre en la sección del panel de ganancias (23 de diciembre de 2026).

**Pendiente de decidir:**

- Las ventas de un artículo borrado dejan de contarse: el pago sigue en `payments` (el hash no se puede reusar), pero ya no hay artículo al cual ligarlo.
- Los pagos anteriores a la migración 4 quedan con neto 0 aunque hayan pasado por el contrato. En la base de producción son pagos a artículos del piloto, que no tienen autor.

## Completar, editar y borrar artículos desde el panel (E1/E4), 19 de diciembre de 2026

El panel del autor gana tres acciones por artículo: subir el PDF que falte, editar los metadatos (`/author/articles/[id]/edit`, reusa los campos del formulario de publicar) y borrar. En la API, endpoints nuevos `PATCH` y `DELETE /api/authors/articles/:id`, ambos con verificación de dueño; la subida del PDF reusa el `PUT` que ya existía (`#87`). El `AuthorArticle` ahora incluye `references` para poder prellenar el formulario de edición.

**Comprobado:**

- API: `pnpm test` en verde (140/140), con pruebas nuevas de editar (acota el precio, deja intactos los campos ausentes, borra `discipline`/`doi` vacíos, rechaza vaciar un obligatorio) y borrar (204, `403` de no dueño, `404` de inexistente, y que desaparece de la lista). `typecheck`/`build` de API y web en verde.
- Flujo real con Freighter en local (testnet): un artículo sin PDF se completó con "Subir PDF" y pasó a "PDF listo"; se editaron sus metadatos (disciplina y DOI) y el cambio quedó en la base; se borró un artículo y desapareció de la lista y de la base.

**No comprobado:**

- El flujo en `paperpay.press` (prod): pendiente del despliegue de la API con la migración 3.

## Publicar artículo y panel del autor en la web (E1/E4), 18 de diciembre de 2026

Formulario de publicar (`/author/publish`) y panel con "mis artículos" (`/author`), sobre los endpoints de `#87`. La web no tiene pruebas automáticas; se probó a mano.

**Comprobado (a mano, con el dev server):**

- `typecheck` y `build:shared` en verde.
- **Flujo completo real con Freighter en local (testnet):** login SEP-10, publicar metadatos, subir el PDF y verlo en el panel. En la base quedó el artículo con su PDF (BLOB, 21 KB) y la identidad del autor creada desde la wallet del login, ligada al artículo por `author_id` (la wallet de cobro es la del autor, no la tesorería).
- `/author/publish`: el formulario renderiza en escritorio y en móvil (375 px), sin scroll horizontal. Campos con `label`, pistas, y el selector de PDF (`accept="application/pdf"`).
- Validación en el cliente: el botón "Publicar" queda deshabilitado hasta tener los obligatorios (título, autores, resumen, editorial, vista previa y PDF), con una pista que lista lo que falta. Un rechazo del servidor muestra su mensaje puntual (ej. "Falta el título"); un error de servidor no se confunde con uno de datos. El precio arranca en `0.50` y acota el rango `[0.05, 2.00]`.
- `/author`: el panel muestra la wallet de cobro, el botón de publicar y la lista de artículos con su chip (`PDF listo` / `Falta el PDF`) y precio. Estados de carga, vacío y error cubiertos. Sin errores de consola.

**No comprobado:**

- El flujo completo en `paperpay.press` (prod): pendiente, incluido el límite de 4.5 MB del rewrite de Vercel.
- El límite de 4.5 MB del rewrite de Vercel para la subida del PDF (nota 2 de Fer): se prueba ya desplegado con un PDF de 5–10 MB. Si corta, se apunta `NEXT_PUBLIC_API_DIRECT_URL` al origen de la API (el PUT va directo; el CORS ya lo permite).

## Precio por artículo en la web (#81), 18 de diciembre de 2026

La web mostraba `$0.50` fijo en varios lugares; ahora lee el `priceUsdc` real del artículo (el mismo que cobra el 402). Cambia la tarjeta del catálogo, el chip de la ficha, el paywall (precio grande, botón y barra móvil) y el modal de pago con Pollar. El hero de la portada mantiene el `$0.50` como ejemplo de marketing, no ligado a un artículo.

También se corrigieron tres textos del flujo de pago que decían `$0.50` fijo: la garantía del stepper y el error de fondos insuficientes ahora muestran el precio real del artículo, y el paso "Firma en tu wallet" ya no repite el monto (sale arriba, en la garantía y en el botón).

**Comprobado (a mano, con el dev server):**

- `typecheck` en verde.
- Con un artículo a `1.25` USDC (precio de prueba en el catálogo): la tarjeta dice "Leer por $1.25", la ficha y el paywall muestran "1.25 USDC" y el botón "Leer por $1.25 USDC". Lo mostrado coincide con el monto del 402.

## Identidad del autor con SEP-10 (#77), 16 de diciembre de 2026

**Comprobado:**

- `pnpm test`: 108 pruebas de la API. Las nuevas cubren:
  - el reto SEP-10 (`POST /api/authors/challenge`): lo arma para una wallet válida y rechaza una wallet inválida o un cuerpo sin wallet;
  - la verificación del reto firmado: devuelve la wallet que firmó, y rechaza un reto sin firmar o firmado por otra wallet;
  - la sesión (`POST /api/authors/session`): abre el token con el reto firmado y la trustline presente, trae `authorId` y `displayName` cuando la wallet ya tiene artículos, y responde `409 NO_TRUSTLINE` cuando falta la trustline (la consulta a Horizon se simula en la prueba);
  - el token de autor lleva audiencia `author`: no sirve como token de lectura ni al revés;
  - la tabla `authors`: `insertIfAbsent` no pisa una wallet ya guardada y `findByWallet` resuelve el autor.

**No comprobado:**

- La firma del reto en el navegador con Freighter o Pollar; las pruebas firman con una llave local.
- La trustline real contra Horizon (en las pruebas se simula la respuesta).
- Todavía no hay pantalla de login de autor en la web: estos endpoints aún no los llama el frontend.

## Catálogo con artículos de autor y PDF tras el pago (E1/E4), 18 de diciembre de 2026

Los artículos que suben los autores (#87) entran al catálogo público en cuanto tienen su PDF, se cobran con la wallet del autor como editorial y el PDF se entrega solo con el token del pago.

**Comprobado:**

- `pnpm test`: 134 pruebas de la API (7 nuevas). Cubren:
  - `GET /api/papers`: un artículo de autor con PDF aparece primero, con `contentFormat: "pdf"`, su precio, la wallet de su autor en `publisherWallet` y sin `fullContentMarkdown`; los del piloto llevan `contentFormat: "markdown"`.
  - Un artículo sin PDF no aparece en el catálogo y `GET /api/papers/:id` responde `404`.
  - `402` de un artículo de autor con el contrato configurado: monto `7500000` (0.75 USDC) y `extra.splitter.publisher` = wallet del autor.
  - Con el token de su pago, `GET /api/papers/:id` devuelve el artículo con `pdfDownloadUrl` y sin Markdown.
  - `GET /api/papers/:id/pdf`: con el token de ese artículo entrega los mismos bytes, `application/pdf`, `inline` con el nombre del archivo y `Cache-Control: private, no-store`; sin token, con el de otro artículo, con un token de autor o con uno inválido responde `401 ACCESS_REQUIRED`; para un artículo del piloto, uno inexistente o uno sin PDF, `404 PDF_NOT_FOUND`.
- Web, a mano en local (API en `:4100` con una base de prueba, `next dev` con `NEXT_PUBLIC_DATA_SOURCE=api`): el catálogo lista el artículo de autor arriba; sin acceso muestra la vista previa y el paywall; con un token de acceso válido en el navegador muestra el bloque «Artículo completo en PDF» con «Abrir PDF» y «Descargar PDF» (el PDF se baja por el proxy `/api/*` de Next con el token en la cabecera), y las referencias. Revisado a 390 px y en escritorio. `typecheck` y `build` en verde.

**No comprobado:**

- El pago real con Freighter de un artículo de autor (necesita la API desplegada con la migración 3 y una wallet de autor con trustline). En local el acceso se dio con un token emitido a mano.
- El clic en «Abrir PDF» en un navegador real (en headless solo se comprobó que el PDF se descargó y el bloque quedó listo).
- El tope de cuerpo del proxy de Vercel también aplica a respuestas: un PDF grande podría no pasar por `paperpay.press/api/*`. Probarlo junto con el formulario de publicar.
- Pollar sigue pagando directo a la tesorería, también en los artículos de autor.

## Alta de artículos por el autor (E1/E4), 17 de diciembre de 2026

Tabla `articles` y endpoints con sesión de autor: metadatos en JSON y contenido en **PDF** (BLOB en la misma base). Backend; la web (formulario de publicar y catálogo desde la base) viene después.

**Comprobado:**

- `pnpm test`: 127 pruebas de la API (19 nuevas). Cubren:
  - `ArticleStore`: guarda y relee metadatos con sus listas (autores, referencias) y opcionales; adjunta un PDF y relee sus bytes (el BLOB no viaja en los metadatos); lista los artículos de un autor del más reciente al más antiguo e ignora los de otros; rechaza un artículo cuyo autor no existe (llave foránea).
  - `POST /api/authors/articles`: publica metadatos con sesión válida (`201`, `hasPdf: false`), crea la identidad del autor en el primer alta ligada a la wallet del login, acota un precio fuera de rango a `[0.05, 2.00]` y aplica el precio por defecto si falta, y rechaza un cuerpo inválido (`400`).
  - `PUT /api/authors/articles/:id/pdf`: sube el PDF de un artículo propio (`200`, `hasPdf: true`); rechaza un cuerpo que no es PDF (`400`), un artículo ajeno (`403`) y uno inexistente (`404`).
  - `GET /api/authors/articles`: devuelve solo los artículos del autor con sesión, con su `hasPdf`, vacío si no ha publicado.
  - Autorización: sin token `401 NO_AUTH`; con token de lectura (audiencia equivocada) `401 INVALID_AUTH`.
  - Errores del body parser en JSON, no en HTML: un PDF que pasa de 15 MB responde `413 PDF_TOO_LARGE`, unos metadatos JSON demasiado grandes `413 PAYLOAD_TOO_LARGE` (sin el mensaje del PDF) y un cuerpo JSON roto `400 INVALID_JSON`, para que el formulario del autor pueda mostrar el mensaje.
- Migración nueva (`articles`) sobre el mismo almacén SQLite, con `PRAGMA user_version`. `build` y `typecheck` en verde.

**No comprobado:**

- No hay formulario de publicar en la web todavía: estos endpoints aún no los llama el frontend.
- ~~El catálogo público sigue leyendo de `data/papers.json`~~: resuelto el 18 de diciembre (sección de arriba).
- No se valida el PDF más allá de su firma `%PDF-` y el tope de 15 MB (no se revisa que no traiga contenido activo ni se rehace el archivo).

## Login y panel de autor en la web (#77), 17 de diciembre de 2026

Frontend del acceso de autor (`/author/login` y `/author`), encima de los endpoints de #85.

**Comprobado a mano, con Freighter en Testnet:**

- Flujo completo de punta a punta con una wallet real: conectar, firmar el reto, abrir la sesión y aterrizar en `/author`. La wallet necesitó activar la trustline de USDC antes de pasar el guard.
- Guard del panel: entrar a `/author` sin sesión redirige a `/author/login`.
- El login no es un destino: con sesión guardada, `/author/login` rebota a `/author`.
- Cerrar sesión limpia el almacenamiento y vuelve al login.
- El reto firmado no se envía a la red: no aparece en Stellar Expert ni paga comisión.
- `pnpm --filter @paperpay/web typecheck` y `build` en verde. Revisado a 390 px, sin scroll horizontal; botón de 48 px.
- Los errores del login tienen textos propios (firma cancelada, USDC no activado, no se pudo iniciar sesión): ya no reusan los textos del pago.

**No comprobado:**

- No hay pruebas automatizadas de la web (la API sí). Todo lo anterior es manual.
- El login de autor con Pollar: por ahora solo Freighter firma el reto (una wallet custodial no firma un reto que no se envía a la red).

## Pago por el contrato de reparto (#75), 16 de diciembre de 2026

**Comprobado:**

- `pnpm test`: 90 pruebas de la API. Las nuevas cubren:
  - el 402 con y sin contrato;
  - la liquidación de `pay` con la confirmación en Horizon;
  - el caso en que la editorial es la tesorería;
  - los rechazos sin enviar nada a la red: otro contrato, otra función, otro artículo, otra editorial, monto menor, otro pagador u otra wallet firmante;
  - los rechazos después de enviar: la red no acepta, la transacción falla, el contrato mueve fondos a otra cuenta o no cobra el precio exacto.
- `pnpm --filter @paperpay/api test:splitter`: pago real en Testnet contra una API local con el contrato `CDE74TBP…GENIN`, transacción `cd0c69c23abfbdf9a7743e240895ab0193b034d2d5aeeb3edf9906981a967caa`.
  - 402 con el contrato, `pay` simulado y firmado, y 200 con JWT.
  - El JWT reabre el artículo y el pago queda en el almacén con 5000000 stroops.
  - Horizon muestra 0.49 y 0.01 USDC. Las dos van a la tesorería porque el artículo todavía no tiene autor con wallet propia.
- En testnet, la simulación de `pay` devuelve `Error(Contract, #10)` sin saldo y `Error(Contract, #13)` sin trustline. La web los muestra como fondos insuficientes y falta de trustline.

**No comprobado:**

- La firma con Freighter en el navegador; el script firma con una llave local la misma transacción que arma la web.
- El 98/2 hacia una editorial distinta de la tesorería, porque ningún artículo tiene todavía autor con wallet propia. El reparto a dos cuentas distintas sí está probado con el contrato solo (#82).
- Si la editorial no tiene trustline, la web le dice al lector que le falta trustline a él.

## Contrato de reparto en testnet (#75), 15 de diciembre de 2026

**Comprobado:**

- `pnpm test:contracts`: 11 pruebas del contrato con un SAC de USDC simulado. Cubren el reparto 98/2, el redondeo a favor de la editorial, el evento `paid`, la firma del lector y los rechazos (monto, id del artículo, comisión, saldo).
- WASM compilado con stellar-cli 30.1.0 y desplegado en testnet: `CDE74TBPPVOQLAU4KQBRPS7QFHU3LG7XFX3T345EHYVDXZXPK5JGENIN`.
- Pago real en testnet con `contracts/scripts/pago-testnet.sh`, transacción `e2da1cb93e6f50f16bb783d123ffcc758fd848306f000bc2dac5a147c9006337`:
  - el lector pagó 0.50 USDC;
  - la editorial recibió 0.49 y la tesorería 0.01, en la misma transacción;
  - Horizon muestra las dos transferencias y el RPC el evento `paid` con el artículo.

**No comprobado:** el contrato todavía no está conectado a la API ni a la web; ningún lector de la web paga por él.

## Almacén durable de pagos (#66), 14 de diciembre de 2026

**Comprobado:** `pnpm test` con 65 pruebas de la API (ya con el precio por artículo de #79). Las nuevas cubren las migraciones, que el archivo conserve los pagos al reabrirlo, que un hash verificado siga dando acceso después de un "reinicio" sin volver a consultar Horizon, que no sirva para otro artículo ni otra wallet, los rechazos por monto menor, otro activo, otro emisor y otro destino (sin guardar nada), que un pago x402 liquidado quede guardado, y que el monto guardado sea el precio del artículo que se cobró (Pollar y x402), no el precio por defecto.

**No comprobado:** un pago real contra la VPS con la base nueva, ni un reinicio real del servicio con systemd.

## Revisión del 27 de septiembre de 2026 (v2.0.0)

Desde la revisión del 25 de septiembre se agregó el pago con Pollar (v2) y el despliegue automático de web y API desde `main`.

**Comprobado en esta revisión:**

- `pnpm test`: 37 pruebas de la API pasan. Incluyen la verificación por hash de Pollar con respuestas de Horizon simuladas: pago válido con reintento idempotente, monto distinto de 0.50 USDC, intento de reutilizar un hash en otro artículo y fallas o timeouts de Horizon.
- `pnpm --filter @paperpay/web typecheck` pasa.
- El workflow de despliegue del frontend terminó con éxito para el commit `8cc686f` (27 sep).

**No comprobado en esta revisión:** no se ejecutó una compra nueva con Freighter ni con Pollar, y no se consultaron el sitio ni la API en producción, porque el entorno de revisión no tenía acceso a esos dominios. El historial del repositorio declara pruebas manuales del flujo de Pollar en Testnet (commit `6970129`) que aquí no se repitieron.

**Límites conocidos de v2:**

- La protección contra reutilizar un hash de Pollar se guarda en memoria: un reinicio de la API o varias instancias la pierden.
- El pago de Pollar se verifica contra la tesorería y el monto, pero el ledger no registra a qué artículo corresponde.

## Revisión del 25 de septiembre de 2026

El repositorio cambió después de la revisión inicial del 24 de septiembre: ahora incluye firma de transacciones con Freighter y una ruta de liquidación clásica en Stellar Testnet.

### Comprobado

- API: 28 pruebas locales de catálogo, 402, JWT, parsing y control del modo demo. El caso de desbloqueo simula la respuesta de liquidación.
- Compilación del monorepo con webpack y arranque local de la API en `NODE_ENV=production` durante la revisión anterior.
- El backend desplegado respondió `mode: SELF_SETTLE` y anunció la tesorería `GAB2NXBPZMJEPZPXMAAEZDJA7SB6ZQRHTT2KF4Z7LMOEAJKSP4JBCWRV` en [su health check](https://paperpay-backend-production.up.railway.app/api/health).
- [Horizon Testnet](https://horizon-testnet.stellar.org/accounts/GAB2NXBPZMJEPZPXMAAEZDJA7SB6ZQRHTT2KF4Z7LMOEAJKSP4JBCWRV/payments?order=desc&limit=20) registraba 12 pagos entrantes de 0.50 USDC cada uno (6 USDC en total) desde tres cuentas entre `2026-09-25T02:27:22Z` y `2026-09-25T05:35:52Z`. Se filtró el emisor USDC `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`.
- La [transacción más reciente consultada](https://horizon-testnet.stellar.org/transactions/37618096068d6f9f4b5785e9681a917b85ad1b0483c9a15eddafc1b9c5bdf80a) tiene `successful: true`, una operación y está en el ledger `4858193`.
- El frontend contiene la ruta `api` + `freighter` que construye un sobre de pago USDC, lo firma y lo envía a la API. El backend `SELF_SETTLE` valida el destino, activo y monto antes de enviarlo a Horizon.

### Alcance de esta evidencia

Horizon confirma transferencias reales en **Testnet**. Su historial no demuestra por sí solo que cada una pasó por el navegador ni qué artículo se desbloqueó. No se ejecutó una compra nueva durante esta revisión. El commit `6904eba` declara una verificación manual del pago con el backend desplegado; aquí se verificó de forma independiente la existencia de los pagos y la configuración pública del backend.

`pnpm --filter @paperpay/api test:testnet` comprueba conectividad, fondeo de una cuenta de prueba y el reto 402; no ejecuta una transferencia de USDC. La ruta del facilitador OpenZeppelin no tiene liquidación real verificada en esta revisión.

El build del frontend pasa con webpack, pero emite advertencias al empaquetar `sodium-native` desde el SDK de Stellar. No se ejecutó una compra nueva en navegador durante esta revisión.

## Pendiente (actualizado al 27 de septiembre)

1. Automatizar o registrar una prueba que vincule la firma (Freighter o Pollar), el hash confirmado, la respuesta `200`, el artículo desbloqueado y el reingreso con JWT.
2. Guardar los hashes verificados en un almacén persistente, con restricción única, antes de pasar a mainnet.
3. Vincular el pago al artículo en un comprobante verificable y evitar que el panel editorial equipare cualquier transferencia USDC con una lectura.
4. Verificar el facilitador OpenZeppelin por separado si se quiere ofrecer ese modo. La ruta actual confirmada usa `SELF_SETTLE`, que espera una transacción clásica completa.
5. Reemplazar los artículos ficticios por material con licencia de distribución.
6. Probar errores de red después del envío: el pago puede quedar confirmado aunque el cliente no reciba la respuesta. El usuario debe consultar su wallet antes de reintentar.

El panel editorial calcula 98%/2% sobre los pagos entrantes, pero el código no realiza ese reparto en el ledger.
