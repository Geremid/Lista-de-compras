import type { Express, RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import { DEFAULT_SUPPLIER_ID, UNITS, type Db, type Sql } from './db.ts';
import { HttpError, requireRole, type LiveEvent } from './http.ts';
import { displayName, normalizeName, parseQuantityMilli } from './normalize.ts';

interface Deps {
  auth: RequestHandler;
  emit: (event: LiveEvent) => Promise<void>;
}

interface PendingRow {
  id: string;
  area: string;
  productId: string;
  productName: string;
  unit: string;
  quantityMilli: number;
  supplierId: string | null;
  supplierName: string | null;
  supplierPhone: string | null;
  restored: boolean;
  urgent: number;
  createdAt: string;
}

interface PurchaseRow {
  id: string;
  productId: string;
  productName: string;
  supplierId: string | null;
  supplierName: string | null;
  unit: string;
  quantityMilli: number;
  confirmedAt: string;
  restoredAt: string | null;
  restoredBy: string | null;
}

const qty = (milli: number) => milli / 1000;
/** $1, $2, … para una lista de valores. */
const placeholders = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `$${i + from}`).join(', ');

function cleanName(raw: unknown, what: string): string {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (name.length < 2 || name.length > 60) throw new HttpError(400, `Escribe el nombre del ${what}.`);
  return displayName(name);
}

function cleanPhone(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const phone = String(raw).trim();
  if (!/^\+?[\d\s-]{6,20}$/.test(phone)) throw new HttpError(400, 'Teléfono no válido. Usa solo números.');
  return phone;
}

function cleanUnit(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (!UNITS.includes(raw as (typeof UNITS)[number])) throw new HttpError(400, 'Unidad no válida.');
  return raw as string;
}

export function ownerRoutes(app: Express, db: Db, { auth, emit }: Deps) {
  const owner = [auth, requireRole('dueno')];

  // ---- Pendientes ---------------------------------------------------------
  /**
   * Suma los aportes pendientes que coinciden en producto, unidad y proveedor.
   * Cada fila conserva sus aportes para mostrar el origen por área.
   */
  app.get('/api/pending', ...owner, async (_req, res) => {
    const rows = await db.all<PendingRow>(
      `SELECT c.id, c.area, c.product_id AS "productId", p.name AS "productName", c.unit,
              c.quantity_milli AS "quantityMilli", c.supplier_id AS "supplierId",
              s.name AS "supplierName", s.phone AS "supplierPhone",
              c.restored_from_item IS NOT NULL AS restored, c.urgent, c.created_at AS "createdAt"
       FROM contributions c
       JOIN products p ON p.id = c.product_id
       LEFT JOIN suppliers s ON s.id = c.supplier_id
       WHERE c.status = 'pending'
       ORDER BY c.created_at, c.id`,
    );

    type Group = {
      key: string;
      productId: string;
      productName: string;
      unit: string;
      supplierId: string | null;
      supplierName: string | null;
      supplierPhone: string | null;
      quantityMilli: number;
      urgent: boolean;
      items: { id: string; area: string; quantity: number; createdAt: string; restored: boolean; urgent: boolean }[];
    };
    const groups = new Map<string, Group>();
    const suppliers = new Map<string, { id: string; name: string; phone: string | null; rows: Group[] }>();

    for (const r of rows) {
      const key = `${r.supplierId ?? '-'}|${r.productId}|${r.unit}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          productId: r.productId,
          productName: r.productName,
          unit: r.unit,
          supplierId: r.supplierId,
          supplierName: r.supplierName,
          supplierPhone: r.supplierPhone,
          quantityMilli: 0,
          urgent: false,
          items: [],
        };
        groups.set(key, g);
      }
      g.quantityMilli += r.quantityMilli;
      // Una fila es urgente si al menos uno de sus aportes lo es.
      g.urgent ||= Boolean(r.urgent);
      g.items.push({
        id: r.id,
        area: r.area,
        quantity: qty(r.quantityMilli),
        createdAt: r.createdAt,
        restored: Boolean(r.restored),
        urgent: Boolean(r.urgent),
      });
    }

    const toApi = ({ quantityMilli, ...g }: Group) => ({ ...g, quantity: qty(quantityMilli) });
    const byName = (a: Group, b: Group) => a.productName.localeCompare(b.productName, 'es');
    const urgentFirst = (a: Group, b: Group) => Number(b.urgent) - Number(a.urgent) || byName(a, b);

    // Las filas urgentes con lugar asignado van a su propio bloque, al inicio del panel.
    // Las urgentes sin lugar siguen en Por asignar (primero), porque falta elegir dónde comprarlas.
    const urgent: Group[] = [];
    const unassigned: Group[] = [];
    for (const g of groups.values()) {
      if (!g.supplierId) unassigned.push(g);
      else if (g.urgent) urgent.push(g);
      else {
        if (!suppliers.has(g.supplierId)) {
          suppliers.set(g.supplierId, { id: g.supplierId, name: g.supplierName!, phone: g.supplierPhone, rows: [] });
        }
        suppliers.get(g.supplierId)!.rows.push(g);
      }
    }

    res.json({
      urgent: urgent
        .sort((a, b) => a.supplierName!.localeCompare(b.supplierName!, 'es') || byName(a, b))
        .map(toApi),
      unassigned: unassigned.sort(urgentFirst).map(toApi),
      suppliers: [...suppliers.values()]
        .sort(
          (a, b) =>
            Number(b.id === DEFAULT_SUPPLIER_ID) - Number(a.id === DEFAULT_SUPPLIER_ID) || a.name.localeCompare(b.name, 'es'),
        )
        .map((s) => ({ ...s, rows: s.rows.sort(byName).map(toApi) })),
    });
  });

  // ---- Confirmar una fila -------------------------------------------------
  /**
   * La pantalla envía los aportes que veía al marcar la casilla y el total mostrado.
   * Si alguno ya no está pendiente o el total no coincide, se rechaza (409) para que
   * el dueño vea la lista actualizada antes de confirmar. Lo que llegó después queda pendiente.
   */
  app.post('/api/purchases', ...owner, async (req, res) => {
    const { contributionIds, quantity } = req.body ?? {};
    if (
      !Array.isArray(contributionIds) ||
      contributionIds.length === 0 ||
      contributionIds.length > 500 ||
      !contributionIds.every((id) => typeof id === 'string') ||
      new Set(contributionIds).size !== contributionIds.length
    ) {
      throw new HttpError(400, 'Faltan los aportes a confirmar.');
    }
    const expectedMilli = parseQuantityMilli(quantity);
    if (expectedMilli === null) throw new HttpError(400, 'Falta la cantidad mostrada.');

    const purchase = await db.transaction(async (tx) => {
      // FOR UPDATE bloquea esos aportes: si el dueño confirma dos veces a la vez,
      // la segunda espera y luego los ve ya completados.
      const rows = await tx.all<PendingRow & { status: string }>(
        `SELECT c.id, c.area, c.product_id AS "productId", p.name AS "productName", c.unit, c.status,
                c.quantity_milli AS "quantityMilli", c.supplier_id AS "supplierId", s.name AS "supplierName", c.urgent
         FROM contributions c JOIN products p ON p.id = c.product_id
         LEFT JOIN suppliers s ON s.id = c.supplier_id
         WHERE c.id IN (${placeholders(contributionIds.length)})
         FOR UPDATE OF c`,
        contributionIds,
      );

      const conflict = () => new HttpError(409, 'La lista cambió mientras confirmabas. Revisa la fila y vuelve a marcarla.');
      if (rows.length !== contributionIds.length || rows.some((r) => r.status !== 'pending')) throw conflict();
      const [first] = rows;
      if (rows.some((r) => r.productId !== first.productId || r.unit !== first.unit || r.supplierId !== first.supplierId)) {
        throw conflict();
      }
      if (!first.supplierId) throw new HttpError(400, 'Asigna un lugar de compra antes de confirmar.');
      const totalMilli = rows.reduce((sum, r) => sum + r.quantityMilli, 0);
      if (totalMilli !== expectedMilli) throw conflict();

      const id = randomUUID();
      const now = new Date().toISOString();
      await tx.run(
        `INSERT INTO purchases (id, product_id, product_name, supplier_id, supplier_name, unit, quantity_milli, confirmed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, first.productId, first.productName, first.supplierId, first.supplierName, first.unit, totalMilli, now],
      );
      for (const r of rows) {
        await tx.run(
          'INSERT INTO purchase_items (id, purchase_id, contribution_id, area, quantity_milli, urgent) VALUES ($1, $2, $3, $4, $5, $6)',
          [randomUUID(), id, r.id, r.area, r.quantityMilli, r.urgent],
        );
        await tx.run("UPDATE contributions SET status = 'completed', purchase_id = $1 WHERE id = $2", [id, r.id]);
      }
      return getPurchase(tx, id);
    });

    await emit({ type: 'contributions.changed' });
    res.status(201).json({ purchase });
  });

  // ---- Últimos completados ------------------------------------------------
  const purchaseCols = `SELECT id, product_id AS "productId", product_name AS "productName", supplier_id AS "supplierId",
           supplier_name AS "supplierName", unit, quantity_milli AS "quantityMilli", confirmed_at AS "confirmedAt",
           restored_at AS "restoredAt", restored_by AS "restoredBy" FROM purchases`;

  async function purchasesToApi(q: Sql, purchases: PurchaseRow[]) {
    if (purchases.length === 0) return [];
    const items = await q.all<{ id: string; purchaseId: string; area: string; quantityMilli: number }>(
      `SELECT id, purchase_id AS "purchaseId", area, quantity_milli AS "quantityMilli" FROM purchase_items
       WHERE purchase_id IN (${placeholders(purchases.length)}) ORDER BY area, id`,
      purchases.map((p) => p.id),
    );
    return purchases.map(({ quantityMilli, ...rest }) => ({
      ...rest,
      quantity: qty(quantityMilli),
      items: items
        .filter((i) => i.purchaseId === rest.id)
        .map((i) => ({ id: i.id, area: i.area, quantity: qty(i.quantityMilli) })),
    }));
  }

  async function getPurchase(q: Sql, id: string) {
    const p = await q.get<PurchaseRow>(`${purchaseCols} WHERE id = $1`, [id]);
    return p ? (await purchasesToApi(q, [p]))[0] : undefined;
  }

  app.get('/api/purchases', ...owner, async (_req, res) => {
    const rows = await db.all<PurchaseRow>(`${purchaseCols} ORDER BY confirmed_at DESC, id LIMIT 50`);
    res.json({ purchases: await purchasesToApi(db, rows) });
  });

  // ---- No llegó · Restaurar -----------------------------------------------
  /**
   * Devuelve la cantidad completa a pendientes con su origen por área. Cada compra
   * se restaura una sola vez: un segundo intento no cambia nada.
   */
  app.post('/api/purchases/:id/restore', ...owner, async (req, res) => {
    const result = await db.transaction(async (tx) => {
      // FOR UPDATE: un doble toque espera al primero y luego ve la compra ya restaurada.
      const p = await tx.get<{ id: string; product_id: string; unit: string; restored_at: string | null }>(
        'SELECT id, product_id, unit, restored_at FROM purchases WHERE id = $1 FOR UPDATE',
        [req.params.id],
      );
      if (!p) throw new HttpError(404, 'Esa compra no existe.');
      if (p.restored_at) return { changed: false };

      // Vuelve al lugar de compra actual del producto, para sumarse a pedidos abiertos compatibles.
      const product = (await tx.get<{ supplier_id: string | null; deleted_at: string | null }>(
        'SELECT supplier_id, deleted_at FROM products WHERE id = $1',
        [p.product_id],
      ))!;
      if (product.deleted_at) throw new HttpError(409, 'Ese producto se eliminó del catálogo; no se puede restaurar.');
      const now = new Date().toISOString();
      const items = await tx.all<{ id: string; area: string; quantity_milli: number; urgent: number }>(
        'SELECT id, area, quantity_milli, urgent FROM purchase_items WHERE purchase_id = $1 ORDER BY id',
        [p.id],
      );
      for (const i of items) {
        await tx.run(
          `INSERT INTO contributions (id, area, product_id, unit, quantity_milli, supplier_id, created_at, restored_from_item, urgent)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [randomUUID(), i.area, p.product_id, p.unit, i.quantity_milli, product.supplier_id, now, i.id, i.urgent],
        );
      }
      // Con una sola cuenta de dueño, el historial registra la fecha y hora de la acción.
      await tx.run("UPDATE purchases SET restored_at = $1, restored_by = 'dueno' WHERE id = $2", [now, p.id]);
      return { changed: true };
    });

    if (result.changed) await emit({ type: 'contributions.changed' });
    res.json({ purchase: await getPurchase(db, req.params.id), alreadyRestored: !result.changed });
  });

  // ---- Catálogo -----------------------------------------------------------
  app.post('/api/suppliers', ...owner, async (req, res) => {
    const name = cleanName(req.body?.name, 'lugar de compra');
    const phone = cleanPhone(req.body?.phone);
    const id = `sup-${randomUUID()}`;
    await db.run('INSERT INTO suppliers (id, name, phone, created_at) VALUES ($1, $2, $3, $4)', [
      id,
      name,
      phone,
      new Date().toISOString(),
    ]);
    await emit({ type: 'catalog.changed' });
    res.status(201).json({ supplier: { id, name, phone } });
  });

  app.patch('/api/suppliers/:id', ...owner, async (req, res) => {
    const current = await db.get<{ id: string; name: string; phone: string | null }>(
      'SELECT id, name, phone FROM suppliers WHERE id = $1',
      [req.params.id],
    );
    if (!current) throw new HttpError(404, 'Ese lugar de compra no existe.');
    const name = 'name' in (req.body ?? {}) ? cleanName(req.body.name, 'lugar de compra') : current.name;
    const phone = 'phone' in (req.body ?? {}) ? cleanPhone(req.body.phone) : current.phone;
    await db.run('UPDATE suppliers SET name = $1, phone = $2 WHERE id = $3', [name, phone, current.id]);
    await emit({ type: 'catalog.changed' });
    res.json({ supplier: { id: current.id, name, phone } });
  });

  /**
   * Eliminar un lugar de compra. Sus productos y sus pedidos pendientes pasan a
   * "Por asignar"; el historial conserva el nombre con que se confirmó cada compra.
   */
  app.delete('/api/suppliers/:id', ...owner, async (req, res) => {
    if (req.params.id === DEFAULT_SUPPLIER_ID) throw new HttpError(400, 'La Tienda por defecto no se puede eliminar.');
    const moved = await db.transaction(async (tx) => {
      if (!(await tx.get('SELECT 1 FROM suppliers WHERE id = $1 FOR UPDATE', [req.params.id]))) {
        throw new HttpError(404, 'Ese lugar de compra no existe.');
      }
      const pending = await tx.run(
        "UPDATE contributions SET supplier_id = NULL WHERE supplier_id = $1 AND status = 'pending'",
        [req.params.id],
      );
      await tx.run('UPDATE contributions SET supplier_id = NULL WHERE supplier_id = $1', [req.params.id]);
      await tx.run('UPDATE purchases SET supplier_id = NULL WHERE supplier_id = $1', [req.params.id]);
      await tx.run('UPDATE products SET supplier_id = NULL WHERE supplier_id = $1', [req.params.id]);
      await tx.run('DELETE FROM suppliers WHERE id = $1', [req.params.id]);
      return pending;
    });
    await emit({ type: 'catalog.changed' });
    if (moved > 0) await emit({ type: 'contributions.changed' });
    res.json({ deleted: true, movedPending: moved });
  });

  /**
   * Eliminar un producto. No se permite si tiene pedidos pendientes. Si tiene historial
   * se oculta y libera su nombre (un pedido futuro con ese nombre crea uno nuevo).
   */
  app.delete('/api/products/:id', ...owner, async (req, res) => {
    await db.transaction(async (tx) => {
      if (!(await tx.get('SELECT 1 FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [req.params.id]))) {
        throw new HttpError(404, 'Ese producto no existe.');
      }
      if (await tx.get("SELECT 1 FROM contributions WHERE product_id = $1 AND status = 'pending'", [req.params.id])) {
        throw new HttpError(409, 'Tiene pedidos pendientes. Confírmalos antes de eliminarlo.');
      }
      if (await tx.get('SELECT 1 FROM contributions WHERE product_id = $1', [req.params.id])) {
        await tx.run("UPDATE products SET deleted_at = $1, name_norm = id || ':eliminado' WHERE id = $2", [
          new Date().toISOString(),
          req.params.id,
        ]);
      } else {
        await tx.run('DELETE FROM products WHERE id = $1', [req.params.id]);
      }
    });
    await emit({ type: 'catalog.changed' });
    res.json({ deleted: true });
  });

  async function checkSupplier(raw: unknown): Promise<string | null> {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw !== 'string' || !(await db.get('SELECT 1 FROM suppliers WHERE id = $1', [raw]))) {
      throw new HttpError(400, 'Ese lugar de compra no existe.');
    }
    return raw;
  }

  async function checkUniqueName(q: Sql, norm: string, exceptId?: string) {
    const other = await q.get<{ id: string }>('SELECT id FROM products WHERE name_norm = $1', [norm]);
    if (other && other.id !== exceptId) throw new HttpError(409, 'Ya existe un producto con ese nombre.');
  }

  app.post('/api/products', ...owner, async (req, res) => {
    const name = cleanName(req.body?.name, 'producto');
    const supplierId = await checkSupplier(req.body?.supplierId);
    const defaultUnit = cleanUnit(req.body?.defaultUnit);
    const norm = normalizeName(name);
    await checkUniqueName(db, norm);
    const id = `prod-${randomUUID()}`;
    const inserted = await db.run(
      `INSERT INTO products (id, name, name_norm, supplier_id, default_unit, created_at)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (name_norm) DO NOTHING`,
      [id, name, norm, supplierId, defaultUnit, new Date().toISOString()],
    );
    if (inserted === 0) throw new HttpError(409, 'Ya existe un producto con ese nombre.');
    await emit({ type: 'catalog.changed' });
    res.status(201).json({ product: { id, name, supplierId, defaultUnit } });
  });

  /**
   * Editar un producto. Si cambia su lugar de compra, sus pendientes se mueven a ese
   * bloque (así sale de "Por asignar") y los pedidos siguientes lo recuerdan.
   * Las compras ya cerradas conservan el proveedor con que se confirmaron.
   */
  app.patch('/api/products/:id', ...owner, async (req, res) => {
    const body = req.body ?? {};
    const current = await db.get<{ id: string; name: string; supplierId: string | null; defaultUnit: string | null }>(
      `SELECT id, name, supplier_id AS "supplierId", default_unit AS "defaultUnit"
       FROM products WHERE id = $1 AND deleted_at IS NULL`,
      [req.params.id],
    );
    if (!current) throw new HttpError(404, 'Ese producto no existe.');

    const name = 'name' in body ? cleanName(body.name, 'producto') : current.name;
    const supplierId = 'supplierId' in body ? await checkSupplier(body.supplierId) : current.supplierId;
    const defaultUnit = 'defaultUnit' in body ? cleanUnit(body.defaultUnit) : current.defaultUnit;
    const norm = normalizeName(name);

    const moved = await db.transaction(async (tx) => {
      await checkUniqueName(tx, norm, current.id);
      await tx.run('UPDATE products SET name = $1, name_norm = $2, supplier_id = $3, default_unit = $4 WHERE id = $5', [
        name,
        norm,
        supplierId,
        defaultUnit,
        current.id,
      ]);
      if (supplierId === current.supplierId) return 0;
      return tx.run("UPDATE contributions SET supplier_id = $1 WHERE product_id = $2 AND status = 'pending'", [
        supplierId,
        current.id,
      ]);
    });

    await emit({ type: 'catalog.changed' });
    if (moved > 0 || name !== current.name) await emit({ type: 'contributions.changed' });
    res.json({ product: { id: current.id, name, supplierId, defaultUnit }, movedPending: moved });
  });
}
