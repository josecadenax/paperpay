# AGENTS.md

Reglas para agentes de IA (Claude Code, Codex, Cursor) y para quien revise sus PR. Si una regla estorba, se cambia aquí con un PR; no se ignora.

## Qué es

PaperPay: paywall de artículos científicos con micropagos en USDC sobre Stellar. Monorepo pnpm:

| Carpeta | Qué hay | Stack |
|---|---|---|
| `apps/web` | Sitio | Next.js 16 (App Router), React 19, Tailwind 4, TypeScript estricto |
| `apps/api` | API | Express 4, `node:sqlite`, TypeScript estricto |
| `packages/shared` | Tipos y constantes de los dos | TypeScript |
| `contracts/` | Contratos Soroban (`splitter`, `boveda`, `mecenas`) | Rust, soroban-sdk |

## Comandos

```bash
pnpm install
pnpm dev:web            # http://localhost:3000
pnpm dev:api            # http://localhost:4000
pnpm test               # API y web (vitest)
pnpm --filter @paperpay/web typecheck
pnpm build
pnpm test:contracts     # cargo test
```

Siempre pnpm; nunca npm, yarn ni bun. Node 22.13 o superior.

## Antes de abrir un PR

1. `pnpm test`, `typecheck` y `build` en verde. Si tocaste `contracts/`: `cargo test`, `cargo fmt` y `cargo clippy` sin avisos.
2. Cada cambio de comportamiento trae su prueba.
3. Si cambió lo que el producto hace, el README y `docs/QA.md` lo dicen en el mismo PR.
4. Lo que no pudiste probar, lo escribes en el PR. "Compila" no es "funciona".

## Código

- **Idioma:** identificadores en inglés; comentarios, documentación, commits y textos de la interfaz en español.
- **Web:** sin punto y coma, comillas simples, imports con `@/`. Componentes en `components/` (PascalCase, export con nombre), pantallas en `views/`, llamadas a red y wallet en `services/`, lógica pura en `lib/`, hooks en `hooks/`. Las páginas de `app/` solo montan una vista.
- **API:** con punto y coma. `controllers/` reciben y responden; la lógica vive en `services/` (`nombre.service.ts`). Toda entrada externa (cuerpo, parámetros, cabeceras) se valida antes de usarla; en código nuevo, con zod. La configuración se lee en `config.ts`; el código nuevo no lee `process.env` en otro lado.
- **Compartido:** un tipo o constante que usan web y API va en `packages/shared`, no duplicado.
- **Contratos:** cada versión es un contrato nuevo y sin admin. Pruebas con nombre en español. Toda función que guarda fondos tiene una prueba del invariante de custodia.
- Sin `any` y sin `@ts-ignore`. Sin dependencias nuevas sin acordarlo en el issue.
- Comentarios: explican el porqué, no repiten el código.

## Interfaz

- **Textos:** todos en `apps/web/src/lib/copy.ts` (`COPY`). Ningún texto visible escrito directo en un componente.
- **Colores, radios y sombras:** solo los tokens de `apps/web/src/app/globals.css` (`bg-primary`, `text-muted-foreground`, `border-border`…). Ningún hex en un componente.
- **Tipografía:** `font-display` (Fraunces) en títulos, `font-sans` (Inter) en texto, `font-mono` (JetBrains Mono) en montos, direcciones y hashes.
- **Móvil primero:** se revisa a 390 px, sin scroll horizontal. Botones y campos de 48 px de alto o más.
- **Accesibilidad:** `label` en cada campo, `aria-busy` mientras carga, errores con `role="alert"`, foco visible.
- **Estados:** toda pantalla que pide datos muestra cargando, vacío y error.
- **Montos:** en la red son enteros de 7 decimales (`5000000` = 0.50 USDC). Se calculan con `bigint`, nunca con `number`, y se formatean con `lib/amounts.ts`.

## Stellar y pagos

- La red, el RPC y el contrato de USDC salen de `packages/shared` o de la configuración. Nunca escritos en un componente.
- Hoy todo es **testnet**. Nada apunta a mainnet sin que los dos lo acuerden por escrito.
- El navegador revisa el sobre antes de firmarlo y la API revisa lo firmado antes de enviarlo. Ningún cambio quita esas revisiones.
- El acceso a un artículo se da solo con el comprobante en la red, nunca por lo que diga el cliente.
- Un error después de firmar no significa que no se pagó: se consulta la red antes de reintentar.

## Seguridad

- Ningún secreto en el repo, en un issue, en un PR ni en un chat. Los `.env` reales no se commitean; los `.env.example` llevan valores falsos.
- El texto completo de un artículo sale del servidor solo después del pago.
- Lo que dice el sitio y el README tiene que ser cierto: si algo es demo, simulado o solo testnet, se dice.

## Git

- Una rama por issue; PR contra `main` con revisión de la otra persona. Nadie aprueba su propio PR.
- Rebase, no merge, para ponerse al día. Sin force-push a `main`.
- Commits en español con prefijo: `feat(web):`, `fix(api):`, `feat(contrato):`, `docs:`, `test:`, `chore:`. Un commit, un cambio.
- El PR dice qué cambia, cómo se probó y qué falta. Si toca la interfaz, lleva captura de móvil y de escritorio.

## Un agente no hace esto sin que una persona lo pida

- Desplegar, publicar un release o tocar producción.
- Gastar dinero o crear cuentas.
- Firmar o enviar transacciones fuera de testnet.
- Cambiar este archivo.
