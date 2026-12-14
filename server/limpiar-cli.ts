import { existsSync } from 'node:fs';
import { clearOrdersAndProducts, openDb } from './db.ts';

/**
 * Deja la base en cero: borra pedidos, compras y productos; conserva los lugares
 * de compra. Antes guarda una copia completa en data/respaldo-<fecha>.db.
 * Se puede correr con el servidor encendido; las pantallas se ponen al día al recargar.
 */
const path = process.env.DATABASE_PATH ?? 'data/pedidos.db';
if (!existsSync(path)) {
  console.log(`No existe ${path}; no hay nada que limpiar.`);
  process.exit(0);
}

const db = openDb(path);
// Hora local, ej. 20261213-220555.
const stamp = new Date().toLocaleString('sv-SE').replace(/[-:]/g, '').replace(' ', '-');
const backup = `data/respaldo-${stamp}.db`;
db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
const deleted = clearOrdersAndProducts(db);
db.close();

console.log(`Respaldo guardado en ${backup}`);
console.log('Borrado:', deleted);
