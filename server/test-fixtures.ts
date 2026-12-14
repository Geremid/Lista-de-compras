import type { Db } from './db.ts';
import { normalizeName } from './normalize.ts';

/** Lugares y productos de ejemplo solo para las pruebas: la app real empieza vacía. */
export function addExampleProducts(db: Db): void {
  const now = new Date().toISOString();
  const insSup = db.prepare('INSERT OR IGNORE INTO suppliers (id, name, created_at) VALUES (?, ?, ?)');
  insSup.run('sup-senora-tomasa', 'Señora Tomasa', now);
  insSup.run('sup-mudito', 'Mudito', now);
  const ins = db.prepare(
    'INSERT OR IGNORE INTO products (id, name, name_norm, supplier_id, created_at) VALUES (?, ?, ?, ?, ?)',
  );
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
