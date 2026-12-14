import { test, describe, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from './app.ts';
import { clearOrdersAndProducts, openDb, type Db } from './db.ts';
import { addExampleProducts } from './test-fixtures.ts';

// Pruebas de aceptación de DESARROLLO.md. Cada prueba arranca con una base limpia.
// Cocina y Sala entran sin contraseña; el panel usa la suya.
const codes = { cocina: '', sala: '', dueno: '000' } as const;
let db: Db;
let server: Server;
let base: string;
let tokens: Record<keyof typeof codes, string>;

async function api(path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(base + path, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}

beforeEach(async () => {
  server?.close();
  db = openDb(':memory:');
  addExampleProducts(db);
  const { app } = createApp(db, { ownerCode: codes.dueno });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  tokens = {} as typeof tokens;
  for (const role of Object.keys(codes) as (keyof typeof codes)[]) {
    tokens[role] = (await api('/api/session', { body: { role, code: codes[role] } })).body.token;
  }
});
after(() => server.close());

const add = (
  area: 'cocina' | 'sala',
  product: { productId?: string; productName?: string },
  quantity: number,
  unit = 'kg',
  urgent = false,
) => api('/api/contributions', { token: tokens[area], body: { id: randomUUID(), ...product, quantity, unit, urgent } });

async function pending() {
  return (await api('/api/pending', { token: tokens.dueno })).body as {
    urgent: any[];
    unassigned: any[];
    suppliers: { id: string; name: string; rows: any[] }[];
  };
}
const rowsOf = async (supplier: string) => (await pending()).suppliers.find((s) => s.name === supplier)?.rows ?? [];
const confirm = (row: any) =>
  api('/api/purchases', { token: tokens.dueno, body: { contributionIds: row.items.map((i: any) => i.id), quantity: row.quantity } });

/** Limón asignado a Mudito, para los casos de suma. */
async function limonEnMudito() {
  const { body } = await api('/api/products', { token: tokens.dueno, body: { name: 'Limón', supplierId: 'sup-mudito' } });
  return body.product.id as string;
}

describe('pendientes del dueño', () => {
  test('Cocina agrega holantao y Sala aceituna: aparecen bajo su proveedor', async () => {
    await add('cocina', { productId: 'prod-holantao' }, 1, 'paquete');
    await add('sala', { productId: 'prod-aceituna' }, 2, 'bolsa');
    assert.deepEqual((await rowsOf('Señora Tomasa')).map((r) => r.productName), ['Holantao']);
    assert.deepEqual((await rowsOf('Mudito')).map((r) => r.productName), ['Aceituna']);
  });

  test('2 kg de Cocina + 1 kg de Sala = una fila de 3 kg; en unidades va aparte', async () => {
    const limon = await limonEnMudito();
    await add('cocina', { productId: limon }, 2);
    await add('sala', { productId: limon }, 1);
    await add('sala', { productId: limon }, 5, 'unid');
    const rows = await rowsOf('Mudito');
    const kg = rows.find((r) => r.unit === 'kg');
    assert.equal(rows.length, 2);
    assert.equal(kg.quantity, 3);
    assert.deepEqual(kg.items.map((i: any) => [i.area, i.quantity]), [['cocina', 2], ['sala', 1]]);
    assert.equal(rows.find((r) => r.unit === 'unid').quantity, 5);
  });

  test('suma decimales sin errores de redondeo', async () => {
    const limon = await limonEnMudito();
    await add('cocina', { productId: limon }, 0.1);
    await add('sala', { productId: limon }, 0.2);
    assert.equal((await rowsOf('Mudito'))[0].quantity, 0.3);
  });
});

describe('confirmar', () => {
  test('marcar 3 kg y luego llega 1 kg: historial 3 kg, fila nueva de 1 kg', async () => {
    const limon = await limonEnMudito();
    await add('cocina', { productId: limon }, 2);
    await add('sala', { productId: limon }, 1);
    const [row] = await rowsOf('Mudito');
    assert.equal((await confirm(row)).status, 201);
    await add('sala', { productId: limon }, 1);

    const rows = await rowsOf('Mudito');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].quantity, 1);
    const { purchases } = (await api('/api/purchases', { token: tokens.dueno })).body;
    assert.equal(purchases[0].quantity, 3);
    assert.equal(purchases[0].supplierName, 'Mudito');
    assert.equal(purchases[0].items.length, 2);
  });

  test('sin confirmar, la fila sigue íntegra (al día siguiente)', async () => {
    const limon = await limonEnMudito();
    await add('cocina', { productId: limon }, 2);
    db.exec("UPDATE contributions SET created_at = '2026-01-01T08:00:00.000Z'"); // "ayer"
    const [row] = await rowsOf('Mudito');
    assert.equal(row.quantity, 2);
  });

  test('un aporte que entra mientras confirma queda pendiente', async () => {
    const limon = await limonEnMudito();
    await add('cocina', { productId: limon }, 2);
    const [seen] = await rowsOf('Mudito'); // lo que el dueño tiene en pantalla
    await add('sala', { productId: limon }, 1); // llega durante la confirmación
    assert.equal((await confirm(seen)).status, 201);
    const rows = await rowsOf('Mudito');
    assert.equal(rows[0].quantity, 1);
    assert.equal(rows[0].items[0].area, 'sala');
  });

  test('confirmar dos veces la misma fila es un conflicto y no duplica', async () => {
    await add('cocina', { productId: 'prod-jamon' }, 1);
    const [row] = await rowsOf('Mudito');
    assert.equal((await confirm(row)).status, 201);
    assert.equal((await confirm(row)).status, 409);
    const n = db.prepare('SELECT COUNT(*) AS n FROM purchases').get() as { n: number };
    assert.equal(n.n, 1);
  });

  test('si el total mostrado no coincide, se rechaza', async () => {
    await add('cocina', { productId: 'prod-jamon' }, 1);
    const [row] = await rowsOf('Mudito');
    const r = await api('/api/purchases', {
      token: tokens.dueno,
      body: { contributionIds: row.items.map((i: any) => i.id), quantity: 2 },
    });
    assert.equal(r.status, 409);
  });

  test('un acceso de área no puede completar compras; la lista conserva cantidades', async () => {
    await add('cocina', { productId: 'prod-jamon' }, 1);
    const [row] = await rowsOf('Mudito');
    const r = await api('/api/purchases', {
      token: tokens.cocina,
      body: { contributionIds: row.items.map((i: any) => i.id), quantity: row.quantity },
    });
    assert.equal(r.status, 403);
    assert.equal((await api('/api/pending', { token: tokens.sala })).status, 403);
    assert.equal((await rowsOf('Mudito'))[0].quantity, 1);
  });
});

describe('restaurar', () => {
  test('restaurar 3 kg con 1 kg abierto muestra 4 kg; repetir no cambia el total', async () => {
    const limon = await limonEnMudito();
    await add('cocina', { productId: limon }, 2);
    await add('sala', { productId: limon }, 1);
    const [row] = await rowsOf('Mudito');
    const { purchase } = (await confirm(row)).body;
    await add('sala', { productId: limon }, 1);

    const first = await api(`/api/purchases/${purchase.id}/restore`, { token: tokens.dueno, body: {} });
    assert.equal(first.status, 200);
    assert.ok(first.body.purchase.restoredAt);
    const [after1] = await rowsOf('Mudito');
    assert.equal(after1.quantity, 4);
    assert.equal(after1.items.filter((i: any) => i.restored).length, 2);
    assert.deepEqual(
      after1.items.filter((i: any) => i.restored).map((i: any) => [i.area, i.quantity]).sort(),
      [['cocina', 2], ['sala', 1]],
    );

    const again = await api(`/api/purchases/${purchase.id}/restore`, { token: tokens.dueno, body: {} });
    assert.equal(again.body.alreadyRestored, true);
    assert.equal((await rowsOf('Mudito'))[0].quantity, 4);
  });

  test('dos restauraciones simultáneas no duplican', async () => {
    await add('cocina', { productId: 'prod-chifle' }, 1, 'bolsa');
    const [row] = await rowsOf('Mudito');
    const { purchase } = (await confirm(row)).body;
    await Promise.all([1, 2, 3].map(() => api(`/api/purchases/${purchase.id}/restore`, { token: tokens.dueno, body: {} })));
    assert.equal((await rowsOf('Mudito'))[0].quantity, 1);
  });

  test('el historial conserva el proveedor aunque el producto cambie de lugar', async () => {
    await add('cocina', { productId: 'prod-wantan' }, 2, 'paquete');
    const [row] = await rowsOf('Señora Tomasa');
    await confirm(row);
    await api('/api/products/prod-wantan', { method: 'PATCH', token: tokens.dueno, body: { supplierId: 'sup-mudito' } });
    const { purchases } = (await api('/api/purchases', { token: tokens.dueno })).body;
    assert.equal(purchases[0].supplierName, 'Señora Tomasa');
  });
});

describe('producto sin proveedor', () => {
  test('aparece en Por asignar; al asignarlo se mueve una vez y se recuerda', async () => {
    const r = await add('cocina', { productName: 'Culantro' }, 1, 'atado');
    const productId = r.body.contribution.productId;
    let p = await pending();
    assert.deepEqual(p.unassigned.map((x) => x.productName), ['Culantro']);

    const assign = () =>
      api(`/api/products/${productId}`, { method: 'PATCH', token: tokens.dueno, body: { supplierId: 'sup-senora-tomasa' } });
    assert.equal((await assign()).body.movedPending, 1);
    assert.equal((await assign()).body.movedPending, 0);

    p = await pending();
    assert.equal(p.unassigned.length, 0);
    assert.equal((await rowsOf('Señora Tomasa')).find((x) => x.productName === 'Culantro').quantity, 1);

    const next = await add('sala', { productName: 'culantro' }, 2, 'atado');
    assert.equal(next.body.contribution.supplierName, 'Señora Tomasa');
    assert.equal((await rowsOf('Señora Tomasa')).find((x) => x.productName === 'Culantro').quantity, 3);
  });

  test('no se puede confirmar sin lugar asignado', async () => {
    await add('cocina', { productName: 'Culantro' }, 1, 'atado');
    const [row] = (await pending()).unassigned;
    assert.equal((await confirm(row)).status, 400);
  });
});

describe('catálogo del dueño', () => {
  test('alta y edición de proveedor con teléfono; el teléfono solo lo ve el dueño', async () => {
    const created = await api('/api/suppliers', { token: tokens.dueno, body: { name: 'mercado central', phone: '987 654 321' } });
    assert.equal(created.status, 201);
    assert.equal(created.body.supplier.name, 'Mercado central');
    const id = created.body.supplier.id;
    await api(`/api/suppliers/${id}`, { method: 'PATCH', token: tokens.dueno, body: { phone: '+51 999 111 222' } });

    const owner = (await api('/api/catalog', { token: tokens.dueno })).body;
    assert.equal(owner.suppliers.find((s: any) => s.id === id).phone, '+51 999 111 222');
    const worker = (await api('/api/catalog', { token: tokens.cocina })).body;
    assert.equal(worker.suppliers.find((s: any) => s.id === id).phone, undefined);
  });

  test('valida teléfono, unidad y nombres duplicados', async () => {
    const t = tokens.dueno;
    assert.equal((await api('/api/suppliers', { token: t, body: { name: 'X lugar', phone: 'llamar' } })).status, 400);
    assert.equal((await api('/api/products', { token: t, body: { name: 'Pan', defaultUnit: 'Kilos' } })).status, 400);
    assert.equal((await api('/api/products', { token: t, body: { name: 'JAMON' } })).status, 409);
  });

  test('la unidad habitual se guarda y la ve el trabajador', async () => {
    await api('/api/products/prod-chifle', { method: 'PATCH', token: tokens.dueno, body: { defaultUnit: 'bolsa' } });
    const { products } = (await api('/api/catalog', { token: tokens.sala })).body;
    assert.equal(products.find((p: any) => p.id === 'prod-chifle').defaultUnit, 'bolsa');
  });

  test('un acceso de área no puede editar el catálogo', async () => {
    const r = await api('/api/products/prod-chifle', { method: 'PATCH', token: tokens.cocina, body: { supplierId: null } });
    assert.equal(r.status, 403);
  });
});

describe('empezar de cero', () => {
  test('el primer pedido de un producto lo crea; los siguientes lo reutilizan', async () => {
    clearOrdersAndProducts(db);
    const first = await add('cocina', { productName: 'Tomate' }, 2);
    const again = await add('sala', { productName: 'tomate' }, 1);
    assert.equal(first.status, 201);
    assert.equal(again.body.contribution.productId, first.body.contribution.productId);
    const { products } = (await api('/api/catalog', { token: tokens.cocina })).body;
    assert.deepEqual(products.map((p: any) => p.name), ['Tomate']);
  });

  test('limpiar borra pedidos, compras (incluso restauradas) y productos, y conserva los lugares', async () => {
    await add('cocina', { productId: 'prod-jamon' }, 1);
    const [row] = await rowsOf('Mudito');
    const { purchase } = (await confirm(row)).body;
    await api(`/api/purchases/${purchase.id}/restore`, { token: tokens.dueno, body: {} });

    const deleted = clearOrdersAndProducts(db);
    assert.deepEqual(deleted, { detalleCompras: 1, compras: 1, pedidos: 2, productos: 5 });
    const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    assert.equal(count('suppliers'), 3); // Mudito, Señora Tomasa y la Tienda por defecto
    assert.deepEqual(await pending(), { urgent: [], unassigned: [], suppliers: [] });
  });
});

describe('urgente', () => {
  test('un pedido urgente aparece primero, en su propio bloque, con su lugar de compra', async () => {
    await add('cocina', { productId: 'prod-jamon' }, 1);
    await add('sala', { productId: 'prod-wantan' }, 2, 'paquete', true);
    const p = await pending();
    assert.deepEqual(p.urgent.map((r) => [r.productName, r.supplierName, r.urgent]), [['Wantan', 'Señora Tomasa', true]]);
    // Ya no se repite en el bloque de su proveedor.
    assert.equal(p.suppliers.find((s) => s.name === 'Señora Tomasa'), undefined);
    assert.deepEqual((await rowsOf('Mudito')).map((r) => r.productName), ['Jamón']);
  });

  test('basta un aporte urgente para que toda la fila lo sea; el detalle dice cuál', async () => {
    await add('cocina', { productId: 'prod-jamon' }, 2);
    await add('sala', { productId: 'prod-jamon' }, 1, 'kg', true);
    const [row] = (await pending()).urgent;
    assert.equal(row.quantity, 3);
    assert.deepEqual(row.items.map((i: any) => [i.area, i.urgent]), [['cocina', false], ['sala', true]]);
  });

  test('un urgente sin lugar asignado queda primero en Por asignar', async () => {
    await add('cocina', { productName: 'Apio' }, 1, 'atado');
    await add('sala', { productName: 'Culantro' }, 1, 'atado', true);
    const p = await pending();
    assert.deepEqual(p.unassigned.map((r) => r.productName), ['Culantro', 'Apio']);
    assert.equal(p.urgent.length, 0);
  });

  test('se confirma como cualquier fila y al restaurar sigue siendo urgente', async () => {
    await add('cocina', { productId: 'prod-chifle' }, 1, 'bolsa', true);
    const [row] = (await pending()).urgent;
    const { purchase } = (await confirm(row)).body;
    assert.equal((await pending()).urgent.length, 0);
    await api(`/api/purchases/${purchase.id}/restore`, { token: tokens.dueno, body: {} });
    const [back] = (await pending()).urgent;
    assert.equal(back.productName, 'Chifle');
    assert.equal(back.items[0].restored, true);
  });

  test('el trabajador ve su pedido marcado urgente; un reintento con otra marca es conflicto', async () => {
    const id = randomUUID();
    const body = { id, productId: 'prod-aceituna', quantity: 1, unit: 'kg', urgent: true };
    const first = await api('/api/contributions', { token: tokens.sala, body });
    assert.equal(first.body.contribution.urgent, true);
    const retry = await api('/api/contributions', { token: tokens.sala, body: { ...body, urgent: false } });
    assert.equal(retry.status, 409);
  });
});

describe('migración', () => {
  test('una base creada por la v0.1 se actualiza sin perder pedidos', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pedidos-'));
    const path = join(dir, 'v1.db');
    try {
      // Esquema exacto de la v0.1 (sin user_version).
      const old = new DatabaseSync(path);
      old.exec(`
        CREATE TABLE suppliers (id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT, created_at TEXT NOT NULL);
        CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_norm TEXT NOT NULL UNIQUE,
          supplier_id TEXT REFERENCES suppliers(id), default_unit TEXT, created_at TEXT NOT NULL);
        CREATE TABLE contributions (id TEXT PRIMARY KEY, area TEXT NOT NULL CHECK (area IN ('cocina', 'sala')),
          product_id TEXT NOT NULL REFERENCES products(id), unit TEXT NOT NULL,
          quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0), supplier_id TEXT REFERENCES suppliers(id),
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')), created_at TEXT NOT NULL);
        CREATE TABLE sessions (token TEXT PRIMARY KEY, role TEXT NOT NULL, created_at TEXT NOT NULL);
        INSERT INTO products VALUES ('p1', 'Limón', 'limon', NULL, NULL, '2026-01-01');
        INSERT INTO contributions (id, area, product_id, unit, quantity_milli, created_at)
          VALUES ('c1', 'cocina', 'p1', 'kg', 2000, '2026-01-01');`);
      old.close();

      const migrated = openDb(path);
      const v = migrated.prepare('PRAGMA user_version').get() as { user_version: number };
      assert.equal(v.user_version, 4);
      assert.ok(migrated.prepare("SELECT 1 FROM suppliers WHERE id = 'sup-default'").get());
      const c = migrated
        .prepare('SELECT quantity_milli, restored_from_item, urgent FROM contributions WHERE id = ?')
        .get('c1') as any;
      assert.equal(c.quantity_milli, 2000);
      assert.equal(c.restored_from_item, null);
      assert.equal(c.urgent, 0);
      migrated.close();
      openDb(path).close(); // abrir de nuevo no vuelve a migrar
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});


describe('Tienda por defecto y eliminar', () => {
  const del = (path: string, token = tokens.dueno) => api(path, { method: 'DELETE', token });
  const catalog = async () => (await api('/api/catalog', { token: tokens.dueno })).body;

  test('la Tienda por defecto va siempre primero y no se puede eliminar', async () => {
    await api('/api/suppliers', { token: tokens.dueno, body: { name: 'Abarrotes Ana' } });
    assert.deepEqual(
      (await catalog()).suppliers.map((s: any) => s.name),
      ['Tienda por defecto', 'Abarrotes Ana', 'Mudito', 'Señora Tomasa'],
    );
    assert.equal((await del('/api/suppliers/sup-default')).status, 400);
  });

  test('un producto nuevo se puede asignar a la Tienda por defecto', async () => {
    const { body } = await add('cocina', { productName: 'Azafrán' }, 1, 'g');
    await api(`/api/products/${body.contribution.productId}`, {
      method: 'PATCH',
      token: tokens.dueno,
      body: { supplierId: 'sup-default' },
    });
    assert.deepEqual((await rowsOf('Tienda por defecto')).map((r) => r.productName), ['Azafrán']);
  });

  test('eliminar un lugar: sus productos y pendientes pasan a Por asignar; el historial conserva el nombre', async () => {
    await add('cocina', { productId: 'prod-jamon' }, 1);
    const [row] = await rowsOf('Mudito');
    await confirm(row);
    await add('sala', { productId: 'prod-aceituna' }, 2, 'bolsa');

    const r = await del('/api/suppliers/sup-mudito');
    assert.equal(r.status, 200);
    assert.equal(r.body.movedPending, 1);
    const p = await pending();
    assert.deepEqual(p.unassigned.map((x) => x.productName), ['Aceituna']);
    assert.equal(p.suppliers.find((s) => s.name === 'Mudito'), undefined);
    assert.equal((await catalog()).products.find((x: any) => x.id === 'prod-jamon').supplierId, null);
    const history = (await api('/api/purchases', { token: tokens.dueno })).body.purchases;
    assert.equal(history[0].supplierName, 'Mudito');
  });

  test('eliminar un producto: sin pendientes sí; con pendientes no', async () => {
    await add('cocina', { productId: 'prod-chifle' }, 1, 'bolsa');
    assert.equal((await del('/api/products/prod-chifle')).status, 409);
    assert.equal((await del('/api/products/prod-wantan')).status, 200);
    assert.equal((await catalog()).products.some((x: any) => x.id === 'prod-wantan'), false);
  });

  test('un producto eliminado con historial se oculta y su nombre queda libre', async () => {
    await add('cocina', { productId: 'prod-chifle' }, 1, 'bolsa');
    const [row] = await rowsOf('Mudito');
    const purchase = (await confirm(row)).body.purchase;
    assert.equal((await del('/api/products/prod-chifle')).status, 200);
    assert.equal((await catalog()).products.some((x: any) => x.name === 'Chifle'), false);
    assert.equal((await api(`/api/purchases/${purchase.id}/restore`, { token: tokens.dueno, body: {} })).status, 409);
    // Volver a pedirlo crea un producto nuevo, en Por asignar.
    const again = await add('sala', { productName: 'chifle' }, 2, 'bolsa');
    assert.equal(again.status, 201);
    assert.notEqual(again.body.contribution.productId, 'prod-chifle');
    assert.deepEqual((await pending()).unassigned.map((x) => x.productName), ['Chifle']);
  });

  test('Cocina y Sala no pueden eliminar', async () => {
    assert.equal((await del('/api/products/prod-wantan', tokens.cocina)).status, 403);
    assert.equal((await del('/api/suppliers/sup-mudito', tokens.sala)).status, 403);
  });
});
