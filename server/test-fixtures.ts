import { DEFAULT_SUPPLIER_ID, DEFAULT_SUPPLIER_NAME, openDb, type Db } from './db.ts';
import { normalizeName } from './normalize.ts';

/**
 * Base para las pruebas: PGlite en memoria. Con TEST_DATABASE_URL las pruebas usan
 * en cambio el mismo conector de Postgres que usa Supabase en internet.
 */
export function openTestDb(): Promise<Db> {
  return openDb({ url: process.env.TEST_DATABASE_URL });
}

/** Deja la base como recién creada: solo la Tienda por defecto. */
export async function resetDb(db: Db): Promise<void> {
  await db.exec('TRUNCATE purchase_items, contributions, purchases, products, suppliers, sessions CASCADE');
  await db.run('INSERT INTO suppliers (id, name, created_at) VALUES ($1, $2, $3)', [
    DEFAULT_SUPPLIER_ID,
    DEFAULT_SUPPLIER_NAME,
    new Date(0).toISOString(),
  ]);
}

/** Lugares y productos de ejemplo solo para las pruebas: la app real empieza vacía. */
export async function addExampleProducts(db: Db): Promise<void> {
  const now = new Date().toISOString();
  for (const [id, name] of [
    ['sup-senora-tomasa', 'Señora Tomasa'],
    ['sup-mudito', 'Mudito'],
  ]) {
    await db.run('INSERT INTO suppliers (id, name, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, name, now]);
  }
  for (const [id, name, supplierId] of [
    ['prod-holantao', 'Holantao', 'sup-senora-tomasa'],
    ['prod-wantan', 'Wantan', 'sup-senora-tomasa'],
    ['prod-jamon', 'Jamón', 'sup-mudito'],
    ['prod-chifle', 'Chifle', 'sup-mudito'],
    ['prod-aceituna', 'Aceituna', 'sup-mudito'],
  ]) {
    await db.run(
      'INSERT INTO products (id, name, name_norm, supplier_id, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
      [id, name, normalizeName(name), supplierId, now],
    );
  }
}
