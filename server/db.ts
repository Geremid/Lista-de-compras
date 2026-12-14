/**
 * Base de datos Postgres.
 * - En internet (Cloudflare Workers): Supabase, con DATABASE_URL.
 * - En la PC y en las pruebas: PGlite, un Postgres que corre dentro de Node, sin cuentas.
 * Las consultas usan parámetros $1, $2… y funcionan igual en los dos.
 */

export const AREAS = ['cocina', 'sala'] as const;
export type Area = (typeof AREAS)[number];

/** Unidades permitidas. Una lista cerrada evita filas separadas por "Kg" vs "kg". */
export const UNITS = ['kg', 'g', 'unid', 'paquete', 'bolsa', 'caja', 'docena', 'litro', 'atado'] as const;
export type Unit = (typeof UNITS)[number];

export const ROLES = [...AREAS, 'dueno'] as const;
export type Role = (typeof ROLES)[number];

/** Lugar de compra fijo para lo que no se sabe dónde comprar. No se puede eliminar. */
export const DEFAULT_SUPPLIER_ID = 'sup-default';
export const DEFAULT_SUPPLIER_NAME = 'Tienda por defecto';
/** Orden de lugares de compra: la Tienda por defecto siempre primero, luego por nombre. */
export const SUPPLIER_ORDER = `(id = '${DEFAULT_SUPPLIER_ID}') DESC, lower(name)`;

/** Consultas disponibles dentro y fuera de una transacción. */
export interface Sql {
  all<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T | undefined>;
  /** Devuelve cuántas filas cambió. */
  run(text: string, params?: unknown[]): Promise<number>;
}

export interface Db extends Sql {
  /** Todo lo que se hace con tx se confirma junto, o nada si algo falla. */
  transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
  /** Varias sentencias sin parámetros. */
  exec(text: string): Promise<void>;
  close(): Promise<void>;
}

/**
 * Esquema completo. Las horas se guardan como texto ISO (ordenan bien como texto).
 * Las cantidades van en milésimas (enteros) para que 0,1 + 0,2 sume exacto.
 */
const SCHEMA_V1 = `
CREATE TABLE suppliers (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE products (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  -- Nombre sin tildes ni mayúsculas: "Limón" y "LIMON" son el mismo producto.
  name_norm     TEXT NOT NULL UNIQUE,
  supplier_id   TEXT REFERENCES suppliers(id),
  default_unit  TEXT,
  -- Un producto con historial no se borra: se oculta y libera su nombre.
  deleted_at    TEXT,
  created_at    TEXT NOT NULL
);

-- Compra confirmada. Guarda nombres y proveedor tal como estaban al cerrarse,
-- para que el historial no cambie si después se edita el catálogo.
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

-- Un aporte es lo que un área pidió. Su id lo genera el cliente por envío:
-- un reintento reutiliza el mismo id, así que nunca se duplica.
CREATE TABLE contributions (
  id                  TEXT PRIMARY KEY,
  area                TEXT NOT NULL CHECK (area IN ('cocina', 'sala')),
  product_id          TEXT NOT NULL REFERENCES products(id),
  unit                TEXT NOT NULL,
  quantity_milli      INTEGER NOT NULL CHECK (quantity_milli > 0),
  supplier_id         TEXT REFERENCES suppliers(id),
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  urgent              SMALLINT NOT NULL DEFAULT 0 CHECK (urgent IN (0, 1)),
  purchase_id         TEXT REFERENCES purchases(id),
  restored_from_item  TEXT,
  created_at          TEXT NOT NULL
);
CREATE INDEX contributions_area_created ON contributions(area, created_at DESC);
CREATE INDEX contributions_status ON contributions(status);

-- Detalle de la compra: un renglón por aporte cubierto.
CREATE TABLE purchase_items (
  id               TEXT PRIMARY KEY,
  purchase_id      TEXT NOT NULL REFERENCES purchases(id),
  contribution_id  TEXT NOT NULL UNIQUE REFERENCES contributions(id),
  area             TEXT NOT NULL,
  quantity_milli   INTEGER NOT NULL,
  urgent           SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX purchase_items_purchase ON purchase_items(purchase_id);

-- Un aporte restaurado apunta al renglón de origen. La unicidad impide que
-- un doble toque en Restaurar duplique cantidades.
ALTER TABLE contributions
  ADD CONSTRAINT contributions_restored_from_fk FOREIGN KEY (restored_from_item) REFERENCES purchase_items(id);
CREATE UNIQUE INDEX contributions_restored_from ON contributions(restored_from_item);

CREATE TABLE sessions (
  token       TEXT PRIMARY KEY,
  role        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

INSERT INTO suppliers (id, name, phone, created_at)
  VALUES ('${DEFAULT_SUPPLIER_ID}', '${DEFAULT_SUPPLIER_NAME}', NULL, '${new Date(0).toISOString()}')
`;

/** Migraciones en orden. La tabla schema_version guarda cuántas se aplicaron. */
const MIGRATIONS = [SCHEMA_V1];
export const SCHEMA_VERSION = MIGRATIONS.length;

/**
 * Aplica las migraciones pendientes. El candado evita que dos instancias del servidor
 * que arrancan a la vez migren al mismo tiempo.
 */
export async function migrate(db: Db): Promise<void> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  await db.transaction(async (tx) => {
    await tx.get('SELECT pg_advisory_xact_lock(724501)');
    const row = await tx.get<{ version: number }>('SELECT version FROM schema_version');
    const done = row?.version ?? 0;
    for (let i = done; i < MIGRATIONS.length; i++) {
      for (const statement of splitStatements(MIGRATIONS[i])) await tx.run(statement);
    }
    if (!row) await tx.run('INSERT INTO schema_version (version) VALUES ($1)', [MIGRATIONS.length]);
    else if (done < MIGRATIONS.length) await tx.run('UPDATE schema_version SET version = $1', [MIGRATIONS.length]);
  });
}

/** Separa un esquema en sentencias (no contiene ';' dentro de textos). */
function splitStatements(sql: string): string[] {
  return sql
    .split(';')
    .map((s) => s.replace(/--[^\n]*/g, '').trim())
    .filter(Boolean);
}

/**
 * Abre la base: Supabase/Postgres si hay url; si no, PGlite en una carpeta local
 * (o en memoria si no se indica carpeta). Aplica las migraciones antes de devolverla.
 */
export async function openDb(options: { url?: string; dir?: string } = {}): Promise<Db> {
  const db = options.url ? await openPostgres(options.url) : await openPglite(options.dir);
  await migrate(db);
  return db;
}

async function openPostgres(url: string): Promise<Db> {
  const { default: postgres } = await import('postgres');
  return wrapPostgres(
    postgres(url, {
      // El pooler de Supabase (puerto 6543) no admite sentencias preparadas.
      prepare: false,
      max: Number(process.env.PG_MAX ?? 3),
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {},
    }),
  );
}

/** Lo mínimo de postgres.js que se usa (así sirve igual en Node y en Cloudflare). */
interface PostgresLike {
  unsafe(text: string, params?: never[]): Promise<ArrayLike<unknown> & Iterable<unknown> & { count: number }>;
  begin<T>(fn: (tx: PostgresLike) => Promise<T>): Promise<T>;
  end(options?: { timeout?: number }): Promise<void>;
}

/** Convierte una conexión de postgres.js en nuestra interfaz Db. */
export function wrapPostgres(sqlClient: unknown): Db {
  const sql = sqlClient as PostgresLike;
  type Runner = Pick<PostgresLike, 'unsafe'>;
  const wrap = (q: Runner): Sql => ({
    all: async (text, params = []) => [...(await q.unsafe(text, params as never[]))] as never[],
    get: async (text, params = []) => (await q.unsafe(text, params as never[]))[0] as never,
    run: async (text, params = []) => (await q.unsafe(text, params as never[])).count,
  });
  return {
    ...wrap(sql),
    transaction: (fn) => sql.begin((tx) => fn(wrap(tx))) as never,
    exec: async (text) => {
      await sql.unsafe(text);
    },
    close: () => sql.end({ timeout: 5 }),
  };
}

/**
 * Db que en cada llamada usa la conexión que devuelve current(). En Cloudflare cada
 * petición tiene su propia conexión (Workers no deja compartirlas entre peticiones).
 */
export function scopedDb(current: () => Db): Db {
  return {
    all: (text, params) => current().all(text, params),
    get: (text, params) => current().get(text, params),
    run: (text, params) => current().run(text, params),
    transaction: (fn) => current().transaction(fn),
    exec: (text) => current().exec(text),
    close: () => current().close(),
  };
}

async function openPglite(dir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = dir ? new PGlite(dir) : new PGlite();
  await pg.waitReady;
  type Runner = { query: typeof pg.query };
  const wrap = (q: Runner): Sql => ({
    all: async (text, params = []) => (await q.query(text, params)).rows as never[],
    get: async (text, params = []) => (await q.query(text, params)).rows[0] as never,
    run: async (text, params = []) => (await q.query(text, params)).affectedRows ?? 0,
  });
  return {
    ...wrap(pg),
    transaction: (fn) => pg.transaction((tx) => fn(wrap(tx as unknown as Runner))),
    exec: async (text) => {
      await pg.exec(text);
    },
    close: () => pg.close(),
  };
}

/**
 * Borra pedidos, compras y productos para empezar de cero. Conserva los lugares
 * de compra y las sesiones abiertas. Devuelve cuántas filas se borraron de cada tabla.
 */
export function clearOrdersAndProducts(db: Db): Promise<Record<string, number>> {
  return db.transaction(async (tx) => {
    // contributions y purchase_items se referencian entre sí: primero se sueltan los enlaces.
    await tx.run('UPDATE contributions SET purchase_id = NULL, restored_from_item = NULL');
    return {
      detalleCompras: await tx.run('DELETE FROM purchase_items'),
      compras: await tx.run('DELETE FROM purchases'),
      pedidos: await tx.run('DELETE FROM contributions'),
      productos: await tx.run('DELETE FROM products'),
    };
  });
}
