import express, { type NextFunction, type Request, type Response } from 'express';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { ROLES, SUPPLIER_ORDER, UNITS, type Area, type Db, type Role } from './db.ts';
import { HttpError, requireRole, roleOf, type Authed, type LiveEvent } from './http.ts';
import { createNotifier, REALTIME_CHANNEL, REALTIME_EVENT, type RealtimeConfig } from './live.ts';
import { displayName, normalizeName, parseQuantityMilli } from './normalize.ts';
import { ownerRoutes } from './owner.ts';

export interface AppConfig {
  /** Contraseña del Panel de Compras (rol dueño). Cocina y Sala entran sin contraseña. */
  ownerCode: string;
  /** Supabase Realtime para los avisos en vivo. Sin él se usa SSE (solo en la PC). */
  realtime?: RealtimeConfig | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sameCode(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

interface ContributionRow {
  id: string;
  area: Area;
  productId: string;
  productName: string;
  unit: string;
  quantityMilli: number;
  supplierId: string | null;
  supplierName: string | null;
  status: 'pending' | 'completed';
  restored: boolean;
  urgent: number;
  createdAt: string;
}

// Postgres pasa a minúsculas los nombres sin comillas: los alias van entre comillas.
const CONTRIBUTION_SELECT = `
  SELECT c.id, c.area, c.product_id AS "productId", p.name AS "productName", c.unit,
         c.quantity_milli AS "quantityMilli", c.supplier_id AS "supplierId", s.name AS "supplierName",
         c.status, c.restored_from_item IS NOT NULL AS restored, c.urgent, c.created_at AS "createdAt"
  FROM contributions c
  JOIN products p ON p.id = c.product_id
  LEFT JOIN suppliers s ON s.id = c.supplier_id`;

function toApi(row: ContributionRow) {
  const { quantityMilli, restored, urgent, ...rest } = row;
  return { ...rest, restored: Boolean(restored), urgent: Boolean(urgent), quantity: quantityMilli / 1000 };
}

export function createApp(db: Db, config: AppConfig) {
  const app = express();
  const { bus, emit } = createNotifier(config.realtime ?? null);

  app.use(express.json({ limit: '20kb' }));

  async function auth(req: Request, _res: Response, next: NextFunction) {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : String(req.query.token ?? '');
    const row = token ? await db.get<{ role: Role }>('SELECT role FROM sessions WHERE token = $1', [token]) : undefined;
    if (!row) return next(new HttpError(401, 'Sesión no válida. Vuelve a ingresar.'));
    (req as Authed).role = row.role;
    next();
  }

  // ---- Configuración pública para el navegador ---------------------------
  // Dice cómo escuchar los avisos en vivo. La clave anon de Supabase es pública.
  app.get('/api/config', (_req, res) => {
    res.json({
      realtime: config.realtime
        ? { url: config.realtime.url, anonKey: config.realtime.anonKey, channel: REALTIME_CHANNEL, event: REALTIME_EVENT }
        : null,
    });
  });

  // ---- Sesión -------------------------------------------------------------
  app.post('/api/session', async (req, res) => {
    const { code } = req.body ?? {};
    const role = req.body?.role ?? req.body?.area; // "area" se mantiene por compatibilidad
    if (!ROLES.includes(role)) throw new HttpError(400, 'Acceso no válido.');
    // Cocina y Sala son accesos abiertos: su sesión solo permite registrar pedidos de su área.
    // Confirmar, restaurar y editar el catálogo siguen reservados al Panel de Compras.
    if (role === 'dueno' && (typeof code !== 'string' || !sameCode(code, config.ownerCode))) {
      throw new HttpError(401, 'Contraseña incorrecta.');
    }
    const token = randomBytes(24).toString('base64url');
    await db.run('INSERT INTO sessions (token, role, created_at) VALUES ($1, $2, $3)', [
      token,
      role,
      new Date().toISOString(),
    ]);
    res.status(201).json({ token, role });
  });

  app.get('/api/session', auth, (req, res) => {
    res.json({ role: roleOf(req) });
  });

  // ---- Catálogo (lectura para todos) -------------------------------------
  app.get('/api/catalog', auth, async (req, res) => {
    const products = await db.all(
      `SELECT p.id, p.name, p.supplier_id AS "supplierId", s.name AS "supplierName", p.default_unit AS "defaultUnit"
       FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.deleted_at IS NULL
       ORDER BY lower(p.name)`,
    );
    // Los teléfonos solo los ve el dueño.
    const cols = roleOf(req) === 'dueno' ? 'id, name, phone' : 'id, name';
    const suppliers = await db.all(`SELECT ${cols} FROM suppliers ORDER BY ${SUPPLIER_ORDER}`);
    res.json({ units: UNITS, products, suppliers });
  });

  // ---- Aportes de Cocina y Sala -------------------------------------------
  const workers = requireRole('cocina', 'sala');

  app.post('/api/contributions', auth, workers, async (req, res) => {
    const area = roleOf(req) as Area;
    const { id, productId, productName, unit, quantity } = req.body ?? {};
    const urgent = req.body?.urgent === true ? 1 : 0;

    if (typeof id !== 'string' || !UUID_RE.test(id)) throw new HttpError(400, 'Falta el identificador del envío.');
    const quantityMilli = parseQuantityMilli(quantity);
    if (quantityMilli === null) throw new HttpError(400, 'La cantidad debe ser un número mayor que cero.');
    if (!UNITS.includes(unit)) throw new HttpError(400, 'Unidad no válida.');

    /** Reintento del mismo envío: devolver lo ya guardado sin duplicar, si los datos coinciden. */
    const sameAsExisting = (existing: ContributionRow) => {
      const sameProduct = productId
        ? existing.productId === productId
        : normalizeName(existing.productName) === normalizeName(String(productName ?? ''));
      const same =
        existing.area === area &&
        sameProduct &&
        existing.unit === unit &&
        existing.quantityMilli === quantityMilli &&
        existing.urgent === urgent;
      if (!same) throw new HttpError(409, 'Este envío ya se registró con otros datos.');
      return { row: existing, created: false };
    };

    let catalogChanged = false;
    const result = await db.transaction(async (tx) => {
      const getContribution = (cid: string) => tx.get<ContributionRow>(`${CONTRIBUTION_SELECT} WHERE c.id = $1`, [cid]);
      const existing = await getContribution(id);
      if (existing) return sameAsExisting(existing);

      let product: { id: string; supplier_id: string | null } | undefined;
      if (typeof productId === 'string' && productId) {
        product = await tx.get('SELECT id, supplier_id FROM products WHERE id = $1 AND deleted_at IS NULL', [productId]);
        if (!product) throw new HttpError(400, 'El producto ya no existe. Actualiza la lista.');
      } else {
        const name = typeof productName === 'string' ? productName.replace(/\s+/g, ' ').trim() : '';
        if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Escribe el nombre del producto.');
        const norm = normalizeName(name);
        // Producto nuevo: queda sin proveedor, en "Por asignar" para el dueño.
        // ON CONFLICT: si otra área lo crea al mismo tiempo, se usa el suyo.
        const inserted = await tx.run(
          'INSERT INTO products (id, name, name_norm, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (name_norm) DO NOTHING',
          [`prod-${randomUUID()}`, displayName(name), norm, new Date().toISOString()],
        );
        catalogChanged = inserted > 0;
        product = await tx.get('SELECT id, supplier_id FROM products WHERE name_norm = $1', [norm]);
      }

      // ON CONFLICT: un reintento que llega mientras el primero aún se guarda no falla.
      const inserted = await tx.run(
        `INSERT INTO contributions (id, area, product_id, unit, quantity_milli, supplier_id, urgent, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
        [id, area, product!.id, unit, quantityMilli, product!.supplier_id, urgent, new Date().toISOString()],
      );
      const row = (await getContribution(id))!;
      return inserted > 0 ? { row, created: true } : sameAsExisting(row);
    });

    // Se avisa solo después del COMMIT, para que nadie lea un dato a medio guardar.
    if (catalogChanged) await emit({ type: 'catalog.changed' });
    if (result.created) await emit({ type: 'contribution.created', area });
    res.status(result.created ? 201 : 200).json({ contribution: toApi(result.row), duplicate: !result.created });
  });

  app.get('/api/contributions/mine', auth, workers, async (req, res) => {
    const rows = await db.all<ContributionRow>(
      `${CONTRIBUTION_SELECT} WHERE c.area = $1 ORDER BY c.created_at DESC LIMIT 30`,
      [roleOf(req)],
    );
    res.json({ contributions: rows.map(toApi) });
  });

  // ---- Panel del dueño ----------------------------------------------------
  ownerRoutes(app, db, { auth, emit });

  // ---- Tiempo real en la PC (Server-Sent Events) -------------------------
  // En Cloudflare no se usa: el navegador escucha Supabase Realtime (ver /api/config).
  app.get('/api/events', auth, (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    const send = (event: LiveEvent) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    bus.on('event', send);
    req.on('close', () => {
      clearInterval(ping);
      bus.off('event', send);
    });
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Ruta no encontrada.')));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err instanceof SyntaxError) return res.status(400).json({ error: 'Solicitud mal formada.' });
    console.error(err);
    res.status(500).json({ error: 'Error del servidor. Intenta de nuevo.' });
  });

  return { app, bus };
}
