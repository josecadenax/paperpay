import fs from 'node:fs';
import path from 'node:path';
import { AuthorStore, getAuthorStore } from './authors.store';

interface SeedAuthor {
  id: string;
  wallet: string;
  displayName: string;
}

/**
 * Siembra la tabla `authors` desde `data/authors.json` (E5, #77). Solo inserta ids
 * que aún no existen: no pisa una wallet ya guardada (p. ej. la que un autor fijó
 * con su reto SEP-10), así el arranque no revierte el cambio. Las wallets del piloto
 * son provisionales hasta tener las reales.
 * Un archivo ausente o una fila inválida se registran, pero no tumban el arranque.
 */
export function seedAuthors(store: AuthorStore = getAuthorStore()): void {
  const seedPath = path.resolve(__dirname, '../../data/authors.json');
  if (!fs.existsSync(seedPath)) {
    console.warn(`[authors.seed] Sin archivo de autores en ${seedPath}; nada que sembrar.`);
    return;
  }

  let seeds: SeedAuthor[];
  try {
    seeds = JSON.parse(fs.readFileSync(seedPath, 'utf-8')) as SeedAuthor[];
  } catch (err) {
    console.error('[authors.seed] No se pudo leer data/authors.json:', err);
    return;
  }

  for (const seed of seeds) {
    try {
      store.insertIfAbsent(seed);
    } catch (err) {
      console.error(`[authors.seed] Autor ${seed.id} omitido:`, err);
    }
  }
  console.log(`[authors.seed] Autores sembrados: ${store.all().length}.`);
}
