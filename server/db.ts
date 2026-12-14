import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

export const AREAS = ['cocina', 'sala'] as const;
export type Area = (typeof AREAS)[number];

/** Unidades permitidas. Una lista cerrada evita filas separadas por "Kg" vs "kg". */
export const UNITS = ['kg', 'g', 'unid', 'paquete', 'bolsa', 'caja', 'docena', 'litro', 'atado'] as const;
export type Unit = (typeof UNITS)[number];

export const ROLES = [...AREAS, 'dueno'] as const;
export type Role = (typeof ROLES)[number];

// v1 usa IF NOT EXISTS porque las bases creadas antes de las migraciones ya la tienen.
const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS suppliers (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  name_norm     TEXT NOT NULL UNIQUE,
  supplier_id   TEXT REFERENCES suppliers(id),
  default_unit  TEXT,
  created_at    TEXT NOT NULL
);

-- Un aporte es lo que un área pidió. Su id lo genera el cliente por envío:
-- un reintento reutiliza el mismo id, así que nunca se duplica.
CREATE TABLE IF NOT EXISTS contributions (
  id              TEXT PRIMARY KEY,
  area            TEXT NOT NULL CHECK (area IN ('cocina', 'sala')),
  product_id      TEXT NOT NULL REFERENCES products(id),
  unit            TEXT NOT NULL,
  quantity_milli  INTEGER NOT NULL CHECK (quantity_milli > 0),
  supplier_id     TEXT REFERENCES suppliers(id),
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS contributions_area_created ON contributions(area, created_at DESC);
CREATE INDEX IF NOT EXISTS contributions_status ON contributions(status);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  role        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
`;

/**
 * Lugares de compra confirmados en el PRD. Ids estables para que la carga sea repetible.
 * No se cargan productos: el catálogo se forma con lo que Cocina y Sala piden,
 * y el Panel de Compras asigna a cada producto nuevo su lugar de compra.
 */
const SEED_SUPPLIERS = [
  { id: 'sup-senora-tomasa', name: 'Señora Tomasa' },
  { id: 'sup-mudito', name: 'Mudito' },
];

/**
 * Compra confirmada por el dueño. Guarda nombres y proveedor tal como estaban
 * al cerrarse, para que el historial no cambie si después se edita el catálogo.
 */
const SCHEMA_V2 = `
CREATE TABLE purchases (
  id              TEXT PRIMARY KEY,
  product_id      TEXT NOT NULL REFERENCES products(id),
  product_name    TEXT NOT NULL,
  supplier_id     TEXT REFERENCES suppliers(id),
  supplier_name   TEXT,
  unit            TEXT NOT NULL,
  quantity_milli  INTEGER NOT NULL CHECK (quantity_milli > 0),
  confirmed_at    TEXT NOT NULL,
  restored_at     TEXT,
  restored_by     TEXT
);
CREATE INDEX purchases_confirmed ON purchases(confirmed_at DESC);

-- Detalle de la compra: un renglón por aporte cubierto.
CREATE TABLE purchase_items (
  id               TEXT PRIMARY KEY,
  purchase_id      TEXT NOT NULL REFERENCES purchases(id),
  contribution_id  TEXT NOT NULL UNIQUE REFERENCES contributions(id),
  area             TEXT NOT NULL,
  quantity_milli   INTEGER NOT NULL
);
CREATE INDEX purchase_items_purchase ON purchase_items(purchase_id);

ALTER TABLE contributions ADD COLUMN purchase_id TEXT REFERENCES purchases(id);
-- Un aporte restaurado apunta al renglón de origen. La unicidad impide que
-- un doble toque en Restaurar duplique cantidades.
ALTER TABLE contributions ADD COLUMN restored_from_item TEXT REFERENCES purchase_items(id);
CREATE UNIQUE INDEX contributions_restored_from ON contributions(restored_from_item);
`;

/** Migraciones en orden. PRAGMA user_version indica cuántas ya se aplicaron. */
const MIGRATIONS = [SCHEMA_V1, SCHEMA_V2];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  migrate(db);
  seed(db);
  return db;
}

function migrate(db: Db): void {
  const { user_version: done } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  MIGRATIONS.forEach((sql, i) => {
    if (i < done) return;
    transaction(db, () => {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  });
}

/** Inserta los lugares de compra iniciales sin pisar cambios que el dueño haya hecho. */
export function seed(db: Db): void {
  const now = new Date().toISOString();
  const insSup = db.prepare('INSERT OR IGNORE INTO suppliers (id, name, created_at) VALUES (?, ?, ?)');
  transaction(db, () => {
    for (const s of SEED_SUPPLIERS) insSup.run(s.id, s.name, now);
  });
}

/**
 * Borra pedidos, compras y productos para empezar de cero. Conserva los lugares
 * de compra y las sesiones abiertas. Devuelve cuántas filas se borraron de cada tabla.
 */
export function clearOrdersAndProducts(db: Db): Record<string, number> {
  return transaction(db, () => {
    // contributions y purchase_items se referencian entre sí: primero se sueltan los enlaces.
    db.exec('UPDATE contributions SET purchase_id = NULL, restored_from_item = NULL');
    const count = (sql: string) => Number(db.prepare(sql).run().changes);
    return {
      detalleCompras: count('DELETE FROM purchase_items'),
      compras: count('DELETE FROM purchases'),
      pedidos: count('DELETE FROM contributions'),
      productos: count('DELETE FROM products'),
    };
  });
}

export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
