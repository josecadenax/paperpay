# Contratos Soroban

## `splitter`: reparto 98% editorial / 2% PaperPay

Cobra una lectura y la reparte en la misma transacción. El USDC va directo de la cuenta del lector a la editorial (monto − comisión) y a la tesorería de PaperPay (comisión). El contrato nunca guarda fondos.

| Función | Qué hace |
| --- | --- |
| `__constructor(token, treasury, fee_bps)` | Fija el token (SAC de USDC), la tesorería y la comisión en puntos base (`200` = 2%, máximo `1000`). No cambia después: no hay admin. |
| `pay(payer, paper_id, publisher, amount) -> Split` | Pide la firma de `payer` sobre la llamada con sus argumentos, mueve `amount − fee` a `publisher` y `fee` a la tesorería, y emite el evento `paid`. |
| `split(amount) -> Split` | El reparto que aplicaría `pay`, sin mover fondos. |
| `config() -> Config` | La configuración fijada al desplegar. |

- **Comisión:** `fee = amount × fee_bps / 10 000`, redondeada hacia abajo. La fracción de stroop queda para la editorial: de $0.50 (`5 000 000`) salen `4 900 000` para la editorial y `100 000` para la tesorería.
- **Evento `paid`:**
  - topics: `["paid", publisher]`;
  - datos: `{ paper_id, payer, amount, fee }`.
  
  Es el comprobante en la red de qué artículo se pagó.
- **Quién valida qué:** el contrato garantiza el reparto. La API sigue decidiendo el precio y la editorial de cada artículo, y valida que el evento coincida antes de dar acceso.
- **Errores:** `FeeTooHigh` (1), `InvalidAmount` (2), `InvalidPaperId` (3; vacío o de más de 64 bytes), `AmountOverflow` (4).

### Probar

Requiere Rust estable y el target `wasm32v1-none` (`rustup target add wasm32v1-none`).

```bash
pnpm test:contracts            # cargo test: 11 pruebas con un SAC de USDC simulado
```

### Compilar el WASM

`soroban-sdk` 29 solo compila el WASM a través de `stellar-cli` v25.2.0 o posterior (no con `cargo build`):

```bash
cd contracts && stellar contract build
```

### Desplegar y pagar en testnet

```bash
stellar keys generate deployer --network testnet --fund
SOURCE=deployer contracts/scripts/desplegar-testnet.sh          # compila y despliega; imprime el contract ID
CONTRACT_ID=C... contracts/scripts/pago-testnet.sh              # paga 0.50 USDC de prueba y comprueba el 98/2
```

`pago-testnet.sh` sí mueve fondos de prueba. Crea un lector y una editorial desechables con Friendbot, le compra 1 USDC de prueba al lector en el DEX de testnet, paga con `pay` y compara los saldos antes y después.

### Estado (15 de diciembre de 2026)

**Desplegado en testnet**, todavía sin conectar a la API ni a la web.

| Qué | Valor |
| --- | --- |
| Contract ID | [`CDE74TBPPVOQLAU4KQBRPS7QFHU3LG7XFX3T345EHYVDXZXPK5JGENIN`](https://stellar.expert/explorer/testnet/contract/CDE74TBPPVOQLAU4KQBRPS7QFHU3LG7XFX3T345EHYVDXZXPK5JGENIN) |
| WASM | `b587b834ff3997de59d25b322b438b8c66660080cca1db16df142536cdeaee22` (4976 bytes, stellar-cli 30.1.0) |
| Despliegue | [`0f08fae2…d66600a`](https://stellar.expert/explorer/testnet/tx/0f08fae2b426d82645a28293360e2248b0680504eb597381ef0891f69d66600a) |
| Token | SAC del USDC de testnet `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Tesorería | `GAB2NXBPZMJEPZPXMAAEZDJA7SB6ZQRHTT2KF4Z7LMOEAJKSP4JBCWRV`, la misma que cobra hoy la API |
| Comisión | 200 bps (2%) |

**Pago de prueba:** [`e2da1cb9…c9006337`](https://stellar.expert/explorer/testnet/tx/e2da1cb93e6f50f16bb783d123ffcc758fd848306f000bc2dac5a147c9006337).
- El lector pagó 0.50 USDC por `autonomous-ai-micropayments`, en una sola transacción.
- La editorial recibió 0.49 y la tesorería 0.01.
- Quedó el evento `paid` con el id del artículo, el lector, el monto y la comisión.
- La editorial y el lector son cuentas desechables de prueba.

Origen: es la primera versión del contrato del fork de Ship It (`fernando-mendoza/paperpay`, commit `fdcdca0`, 23-nov-2026), traída sin cambios. La decisión del 10-dic (`docs/TAREAS_Y_ENTREGABLES.md`) lo toma como base del entregable 1 del SOW del Instaward (reparto 98/2 atómico). Su evento `paid` sirve como comprobante del artículo para el entregable 2.
