import express, { type NextFunction, type Request, type Response } from 'express';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { ROLES, UNITS, transaction, type Area, type Db, type Role, SUPPLIER_ORDER } from './db.ts';
import { HttpError, requireRole, roleOf, type Authed, type LiveEvent } from './http.ts';
import { displayName, normalizeName, parseQuantityMilli } from './normalize.ts';
import { ownerRoutes } from './owner.ts';

export interface AppConfig {
  /** Contraseña del Panel de Compras (rol dueño). Cocina y Sala entran sin contraseña. */
  ownerCode: string;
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
  restored: number;
  urgent: number;
  createdAt: string;
}

const CONTRIBUTION_SELECT = `
  SELECT c.id, c.area, c.product_id AS productId, p.name AS productName, c.unit,
         c.quantity_milli AS quantityMilli, c.supplier_id AS supplierId, s.name AS supplierName,
         c.status, c.restored_from_item IS NOT NULL AS restored, c.urgent, c.created_at AS createdAt
  FROM contributions c
  JOIN products p ON p.id = c.product_id
  LEFT JOIN suppliers s ON s.id = c.supplier_id`;

function toApi(row: ContributionRow) {
  const { quantityMilli, restored, urgent, ...rest } = row;
  return { ...rest, restored: Boolean(restored), urgent: Boolean(urgent), quantity: quantityMilli / 1000 };
}

export function createApp(db: Db, config: AppConfig) {
  const app = express();
  const bus = new EventEmitter();
  bus.setMaxListeners(0);
  const emit = (event: LiveEvent) => bus.emit('event', event);

  app.use(express.json({ limit: '20kb' }));

  const findSession = db.prepare('SELECT role FROM sessions WHERE token = ?');

  function auth(req: Request, _res: Response, next: NextFunction) {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : String(req.query.token ?? '');
    const row = token ? (findSession.get(token) as { role: Role } | undefined) : undefined;
    if (!row) return next(new HttpError(401, 'Sesión no válida. Vuelve a ingresar.'));
    (req as Authed).role = row.role;
    next();
  }

  // ---- Sesión -------------------------------------------------------------
  app.post('/api/session', (req, res) => {
    const { code } = req.body ?? {};
    const role = req.body?.role ?? req.body?.area; // "area" se mantiene por compatibilidad
    if (!ROLES.includes(role)) throw new HttpError(400, 'Acceso no válido.');
    // Cocina y Sala son accesos abiertos: su sesión solo permite registrar pedidos de su área.
    // Confirmar, restaurar y editar el catálogo siguen reservados al Panel de Compras.
    if (role === 'dueno' && (typeof code !== 'string' || !sameCode(code, config.ownerCode))) {
      throw new HttpError(401, 'Contraseña incorrecta.');
    }
    const token = randomBytes(24).toString('base64url');
    db.prepare('INSERT INTO sessions (token, role, created_at) VALUES (?, ?, ?)').run(
      token,
      role,
      new Date().toISOString(),
    );
    res.status(201).json({ token, role });
  });

  app.get('/api/session', auth, (req, res) => {
    res.json({ role: roleOf(req) });
  });

  // ---- Catálogo (lectura para todos) -------------------------------------
  app.get('/api/catalog', auth, (req, res) => {
    const products = db
      .prepare(
        `SELECT p.id, p.name, p.supplier_id AS supplierId, s.name AS supplierName, p.default_unit AS defaultUnit
         FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.deleted_at IS NULL
         ORDER BY p.name COLLATE NOCASE`,
      )
      .all();
    // Los teléfonos solo los ve el dueño.
    const cols = roleOf(req) === 'dueno' ? 'id, name, phone' : 'id, name';
    const suppliers = db.prepare(`SELECT ${cols} FROM suppliers ORDER BY ${SUPPLIER_ORDER}`).all();
    res.json({ units: UNITS, products, suppliers });
  });

  // ---- Aportes de Cocina y Sala -------------------------------------------
  const getContribution = db.prepare(`${CONTRIBUTION_SELECT} WHERE c.id = ?`);
  const workers = requireRole('cocina', 'sala');

  app.post('/api/contributions', auth, workers, (req, res) => {
    const area = roleOf(req) as Area;
    const { id, productId, productName, unit, quantity } = req.body ?? {};
    const urgent = req.body?.urgent === true ? 1 : 0;

    if (typeof id !== 'string' || !UUID_RE.test(id)) throw new HttpError(400, 'Falta el identificador del envío.');
    const quantityMilli = parseQuantityMilli(quantity);
    if (quantityMilli === null) throw new HttpError(400, 'La cantidad debe ser un número mayor que cero.');
    if (!UNITS.includes(unit)) throw new HttpError(400, 'Unidad no válida.');

    let catalogChanged = false;
    const result = transaction(db, () => {
      // Reintento del mismo envío: devolver lo ya guardado sin duplicar.
      const existing = getContribution.get(id) as unknown as ContributionRow | undefined;
      if (existing) {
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
      }

      let product: { id: string; supplier_id: string | null } | undefined;
      if (typeof productId === 'string' && productId) {
        product = db.prepare('SELECT id, supplier_id FROM products WHERE id = ? AND deleted_at IS NULL').get(productId) as typeof product;
        if (!product) throw new HttpError(400, 'El producto ya no existe. Actualiza la lista.');
      } else {
        const name = typeof productName === 'string' ? productName.replace(/\s+/g, ' ').trim() : '';
        if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Escribe el nombre del producto.');
        const norm = normalizeName(name);
        product = db.prepare('SELECT id, supplier_id FROM products WHERE name_norm = ?').get(norm) as typeof product;
        if (!product) {
          // Producto nuevo: queda sin proveedor, en "Por asignar" para el dueño.
          const newId = `prod-${randomUUID()}`;
          db.prepare('INSERT INTO products (id, name, name_norm, created_at) VALUES (?, ?, ?, ?)').run(
            newId,
            displayName(name),
            norm,
            new Date().toISOString(),
          );
          product = { id: newId, supplier_id: null };
          catalogChanged = true;
        }
      }

      db.prepare(
        `INSERT INTO contributions (id, area, product_id, unit, quantity_milli, supplier_id, urgent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, area, product.id, unit, quantityMilli, product.supplier_id, urgent, new Date().toISOString());
      return { row: getContribution.get(id) as unknown as ContributionRow, created: true };
    });

    // Se avisa solo después del COMMIT, para que nadie lea un dato a medio guardar.
    if (catalogChanged) emit({ type: 'catalog.changed' });
    if (result.created) emit({ type: 'contribution.created', area });
    res.status(result.created ? 201 : 200).json({ contribution: toApi(result.row), duplicate: !result.created });
  });

  app.get('/api/contributions/mine', auth, workers, (req, res) => {
    const rows = db
      .prepare(`${CONTRIBUTION_SELECT} WHERE c.area = ? ORDER BY c.created_at DESC LIMIT 30`)
      .all(roleOf(req)) as unknown as ContributionRow[];
    res.json({ contributions: rows.map(toApi) });
  });

  // ---- Panel del dueño ----------------------------------------------------
  ownerRoutes(app, db, { auth, emit });

  // ---- Tiempo real (Server-Sent Events) ----------------------------------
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
