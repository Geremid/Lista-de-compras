/**
 * Copia los datos de la versión anterior (archivo SQLite data/pedidos.db) a la base
 * actual: PGlite en la PC o, con DATABASE_URL en .env, Supabase.
 * Lo que ya existe en destino no se toca. Se puede correr más de una vez.
 * Uso: npm run importar            (o: npm run importar -- otra/ruta.db)
 */
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describeDb, openConfiguredDb, readConfig } from '../server/config.ts';

const source = process.argv[2] ?? 'data/pedidos.db';
if (!existsSync(source)) {
  console.log(`No existe ${source}; no hay nada que importar.`);
  process.exit(0);
}

const old = new DatabaseSync(source, { readOnly: true });
const tables = new Set(
  (old.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name),
);
if (!tables.has('suppliers') || !tables.has('products')) {
  console.error(`${source} no parece una base de la app (no tiene lugares ni productos).`);
  process.exit(1);
}
const columns = (table: string) =>
  new Set((old.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
// Una tabla que no existía en esa versión se trata como vacía.
const rows = (table: string) =>
  tables.has(table) ? (old.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[]) : [];

const config = readConfig();
const db = await openConfiguredDb(config);
const count: Record<string, number> = {};

await db.transaction(async (tx) => {
  async function copy(table: string, cols: string[]) {
    const have = columns(table);
    const used = cols.filter((c) => have.has(c));
    const marks = used.map((_, i) => `$${i + 1}`).join(', ');
    count[table] = 0;
    for (const r of rows(table)) {
      count[table] += await tx.run(
        `INSERT INTO ${table} (${used.join(', ')}) VALUES (${marks}) ON CONFLICT DO NOTHING`,
        used.map((c) => r[c] ?? null),
      );
    }
  }
  await copy('suppliers', ['id', 'name', 'phone', 'created_at']);
  await copy('products', ['id', 'name', 'name_norm', 'supplier_id', 'default_unit', 'deleted_at', 'created_at']);
  await copy('purchases', [
    'id', 'product_id', 'product_name', 'supplier_id', 'supplier_name', 'unit',
    'quantity_milli', 'confirmed_at', 'restored_at', 'restored_by',
  ]);
  // Primero sin el enlace a "restaurado desde": ese renglón se copia después.
  await copy('contributions', [
    'id', 'area', 'product_id', 'unit', 'quantity_milli', 'supplier_id', 'status', 'urgent', 'purchase_id', 'created_at',
  ]);
  await copy('purchase_items', ['id', 'purchase_id', 'contribution_id', 'area', 'quantity_milli', 'urgent']);
  for (const r of rows('contributions')) {
    if (r.restored_from_item) {
      await tx.run('UPDATE contributions SET restored_from_item = $1 WHERE id = $2 AND restored_from_item IS NULL', [
        r.restored_from_item,
        r.id,
      ]);
    }
  }
});

old.close();
await db.close();
console.log(`Destino: ${describeDb(config)}`);
console.log('Filas copiadas (las que ya existían se omiten):', count);
