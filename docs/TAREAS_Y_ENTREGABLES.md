# PaperPay · Tareas y entregables (Instaward December)

> Documento vivo. Conecta las tareas del tablero "PaperPay Instaward December" con los entregables del SOW y con el estado real del código. Si una decisión cambia, se edita aquí en el mismo PR que la implementa.

El trabajo se divide en dos tracks: **lector** (Fernando) y **editorial/autores** (José Luis), más **infraestructura**. Cada historia es un issue en el tablero.

---

## 1. Entregables del SOW

El SOW del Instaward compromete tres entregables en 30 días:

| # | Entregable | En una línea |
|---|---|---|
| **D1** | Reparto on-chain 98/2 | Un contrato Soroban reparte 0.49 a la editorial y 0.01 a PaperPay en la misma transacción, verificable en la red. |
| **D2** | Pago ligado al artículo + registro durable | El pago identifica el artículo (memo) y se guarda en un almacén persistente con uso único; no se pierde al reiniciar ni se reutiliza. |
| **D3** | Mainnet + piloto con contenido real | Desplegar el cobro en Mainnet y correr un piloto con contenido licenciado o de acceso abierto (sin los 52 artículos ficticios). |

---

## 2. Los dos tracks y sus issues

### Track lector (Fernando)

| Issue | Historia | Entregable |
|---|---|---|
| #64 | L1 · Conectar wallet como identidad | base UX |
| #65 | L2 · Pago que identifica el artículo (memo) | D2 |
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
| #78 | E6 · Contenido con licencia o acceso abierto | **D3** |

### Infraestructura

| Issue | Tarea | Estado |
|---|---|---|
| #63 | Apuntar la web al backend de la VPS | **hecho** (2026-12-09) |
| #71 | CI/CD del backend en la VPS | pendiente |

---

## 3. Mapa: entregables ↔ tareas

```mermaid
flowchart LR
  D1["D1 · Reparto on-chain"]
  D2["D2 · Memo + registro durable"]
  D3["D3 · Mainnet + piloto"]

  D1 --> E3["E3 #75"]
  D2 --> L2["L2 #65"]
  D2 --> L3["L3 #66"]
  D2 --> L4["L4 #67"]
  D2 --> L5["L5 #68"]
  D2 --> E4["E4 #76"]
  D3 --> E6["E6 #78"]
  D3 --> INFRA["Despliegue + #71"]
```

El track editorial aporta el reparto (D1) y la atribución de ingresos (parte de D2). El track lector aporta el memo y el registro durable (D2). D3 (Mainnet y piloto) se apoya en ambos y en infraestructura.

---

## 4. Grafo de dependencias entre tareas

```mermaid
flowchart TD
  subgraph EDIT["Editorial · José Luis"]
    E5["E5 #77 Identidad"]
    E1["E1 #73 Publicar"]
    E2["E2 #74 Precio por artículo"]
    E3["E3 #75 Reparto on-chain"]
    E4["E4 #76 Panel de ingresos"]
    E6["E6 #78 Contenido licenciado"]
  end
  subgraph READ["Lector · Fernando"]
    L1["L1 #64 Conectar wallet"]
    L2["L2 #65 Pago con memo"]
    L3["L3 #66 Registro durable"]
    L4["L4 #67 Acceso permanente"]
    L5["L5 #68 Recuperar pago"]
  end
  DEC{"Decisión: memo clásico vs contrato Soroban"}

  E5 --> E1 --> E2
  E1 --> E3
  E1 --> E6
  L3 --> L2
  L3 --> L4
  L3 --> L5
  DEC --> E3
  DEC --> L2
  L2 --> E4
  L3 --> E4
  E1 --> E4
```

Lecturas del grafo:
- **E5 es la base** del track editorial; no depende de nada.
- **L3 (registro durable) es la base** del track lector; L2, L4 y L5 se apoyan en ella.
- **E4 (panel de ingresos) depende de ambos tracks:** necesita el memo (L2), el registro durable (L3) y el dueño del artículo (E1).
- La **decisión memo vs Soroban** gatea E3 y L2 (y por lo tanto E4).

---

## 5. Flujo de pago y reparto: hoy vs objetivo

### Hoy

```mermaid
flowchart LR
  R["Lector"] -->|"0.50 USDC"| T["Tesorería única (GAB2NX…)"]
  T -.->|"98/2 solo visual"| P["Panel editorial (estimación desde Horizon)"]
```

Hoy el pago va completo a una sola tesorería, el reparto 98/2 es un cálculo visual (no on-chain) y el panel estima ingresos leyendo Horizon, sin saber qué artículo se leyó.

### Objetivo

```mermaid
flowchart LR
  R["Lector"] -->|"pago que identifica el artículo"| C["Contrato Soroban (reparto)"]
  C -->|"0.49 USDC"| ED["Wallet de la editorial"]
  C -->|"0.01 USDC"| PP["Wallet PaperPay"]
  C -.->|"hash + artículo + wallet"| DB["Registro durable (#66)"]
  DB --> PANEL["Panel editorial por artículo (#76)"]
```

En el objetivo, un contrato reparte el pago en la misma transacción y el registro durable guarda qué wallet compró qué artículo, lo que alimenta el panel por artículo y el acceso permanente.

---

## 6. Decisión clave: memo clásico vs contrato Soroban

Es la decisión que más amarra los dos tracks (ver #65):

- **Pago clásico con memo:** la transacción lleva en el memo el hash del artículo. Simple, ya sabemos que Freighter lo soporta; **falta confirmar si Pollar permite `memo` en `sendPayment`**. El reparto 98/2 tendría que hacerse aparte (hoy es visual).
- **Contrato Soroban:** el reparto 98/2 ocurre on-chain en la misma transacción (cumple D1), pero una llamada a contrato **no lleva memo clásico**, así que la identificación del artículo pasaría por un argumento del contrato o por el registro durable, no por el memo.

Impacto: afecta **E3** (reparto), **E4** (atribución de ingresos) y **L2** (cómo paga el lector). Conviene cerrarla entre los dos antes de arrancar E3/E4 y L2.

---

## 7. Estado actual verificado del código

- **Precio por artículo:** los datos (`apps/api/data/papers.json`) ya traen `priceUsdc` y la vista previa lo expone, pero el backend cobra y verifica el **0.50 global** (`DEFAULT_PAPER_PRICE_STROOPS` en `x402.service` y `payment-verification.service`). E2 está a medio camino.
- **Pagos verificados:** viven en memoria; un reinicio los borra (#56, ahora #66).
- **Panel editorial:** `apps/web/src/services/editorial.ts` lee pagos entrantes a la tesorería en Horizon y estima el 98/2; no atribuye por artículo.
- **Tesorería:** una sola cuenta (`GAB2NX…CWRV`); no hay dirección de cobro por editorial.
- **Reparto on-chain / Soroban:** no implementado (#30, ahora E3/#75).
- **Red:** todo testnet.

---

## 8. Orden de trabajo sugerido

1. **Cerrar la decisión memo vs Soroban** (sección 6), porque gatea E3, E4 y L2.
2. **Base en paralelo, sin bloqueo:** E2 (precio por artículo) y E5 (identidad) del lado editorial; L1 y L6 del lado lector.
3. **Columna vertebral:** L3 (registro durable), que habilita L2, L4, L5 y la atribución de E4.
4. **Entregables fuertes:** E3 (reparto, D1) una vez tomada la decisión; E4 (panel por artículo) sobre L2 y L3.
5. **D3 al final:** E6 (contenido licenciado) y Mainnet, apoyados en #71.
