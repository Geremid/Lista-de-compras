import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { openDb } from './db.ts';

const port = Number(process.env.API_PORT ?? 3001);
const dbPath = process.env.DATABASE_PATH ?? 'data/pedidos.db';

// Contraseña del Panel de Compras. Se puede cambiar con CODIGO_PANEL en .env.
const ownerCode = process.env.CODIGO_PANEL || '000';

const db = openDb(dbPath);
const { app } = createApp(db, { ownerCode });

// En producción el mismo servidor entrega la web compilada.
const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile('index.html', { root: dist }));
}

app.listen(port, (err) => {
  if (err) throw err;
  console.log(`API lista en http://localhost:${port} (base: ${dbPath})`);
});
