import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizeName } from './normalize.ts';

export type Db = DatabaseSync;

export const AREAS = ['cocina', 'sala'] as const;
export type Area = (typeof AREAS)[number];

/** Unidades permitidas. Una lista cerrada evita filas separadas por "Kg" vs "kg". */
export const UNITS = ['kg', 'g', 'unid', 'paquete', 'bolsa', 'caja', 'docena', 'litro', 'atado'] as const;
export type Unit = (typeof UNITS)[number];

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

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

/** Catálogo inicial confirmado en el PRD. Ids estables para que la carga sea repetible. */
const SEED_SUPPLIERS = [
  { id: 'sup-senora-tomasa', name: 'Señora Tomasa' },
  { id: 'sup-mudito', name: 'Mudito' },
];
const SEED_PRODUCTS = [
  { id: 'prod-holantao', name: 'Holantao', supplierId: 'sup-senora-tomasa' },
  { id: 'prod-wantan', name: 'Wantan', supplierId: 'sup-senora-tomasa' },
  { id: 'prod-jamon', name: 'Jamón', supplierId: 'sup-mudito' },
  { id: 'prod-chifle', name: 'Chifle', supplierId: 'sup-mudito' },
  { id: 'prod-aceituna', name: 'Aceituna', supplierId: 'sup-mudito' },
];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  seed(db);
  return db;
}

/** Inserta el catálogo inicial sin pisar cambios que el dueño haya hecho. */
export function seed(db: Db): void {
  const now = new Date().toISOString();
  const insSup = db.prepare('INSERT OR IGNORE INTO suppliers (id, name, created_at) VALUES (?, ?, ?)');
  const insProd = db.prepare(
    'INSERT OR IGNORE INTO products (id, name, name_norm, supplier_id, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  transaction(db, () => {
    for (const s of SEED_SUPPLIERS) insSup.run(s.id, s.name, now);
    for (const p of SEED_PRODUCTS) insProd.run(p.id, p.name, normalizeName(p.name), p.supplierId, now);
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
