import type { Db } from './db.ts';
import { normalizeName } from './normalize.ts';

/** Productos de ejemplo solo para las pruebas: la app real empieza sin productos. */
export function addExampleProducts(db: Db): void {
  const ins = db.prepare(
    'INSERT OR IGNORE INTO products (id, name, name_norm, supplier_id, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  const now = new Date().toISOString();
  for (const [id, name, supplierId] of [
    ['prod-holantao', 'Holantao', 'sup-senora-tomasa'],
    ['prod-wantan', 'Wantan', 'sup-senora-tomasa'],
    ['prod-jamon', 'Jamón', 'sup-mudito'],
    ['prod-chifle', 'Chifle', 'sup-mudito'],
    ['prod-aceituna', 'Aceituna', 'sup-mudito'],
  ]) {
    ins.run(id, name, normalizeName(name), supplierId, now);
  }
}
