import { mkdirSync, writeFileSync } from 'node:fs';
import { clearOrdersAndProducts } from './db.ts';
import { describeDb, openConfiguredDb, readConfig } from './config.ts';

/**
 * Deja la base en cero: borra pedidos, compras y productos; conserva los lugares
 * de compra. Antes guarda una copia de todo en data/respaldo-<fecha>.json.
 * Usa la misma base que la app: con DATABASE_URL en .env limpia la de Supabase.
 */
const config = readConfig();
const db = await openConfiguredDb(config);

const backup: Record<string, unknown[]> = {};
for (const table of ['suppliers', 'products', 'contributions', 'purchases', 'purchase_items']) {
  backup[table] = await db.all(`SELECT * FROM ${table}`);
}
// Hora local, ej. 20261213-220555.
const stamp = new Date().toLocaleString('sv-SE').replace(/[-:]/g, '').replace(' ', '-');
mkdirSync('data', { recursive: true });
const file = `data/respaldo-${stamp}.json`;
writeFileSync(file, JSON.stringify(backup, null, 2));

const deleted = await clearOrdersAndProducts(db);
await db.close();

console.log(`Base: ${describeDb(config)}`);
console.log(`Respaldo guardado en ${file}`);
console.log('Borrado:', deleted);
