import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { openDb } from './db.ts';

const port = Number(process.env.API_PORT ?? 3001);
const dbPath = process.env.DATABASE_PATH ?? 'data/pedidos.db';

function code(name: string, devDefault: string): string {
  const value = process.env[name];
  if (value) return value;
  if (process.env.NODE_ENV === 'production') throw new Error(`Falta la variable de entorno ${name}.`);
  console.warn(`[aviso] ${name} no está definida; usando el código de desarrollo "${devDefault}".`);
  return devDefault;
}

const db = openDb(dbPath);
const { app } = createApp(db, {
  accessCodes: {
    cocina: code('CODIGO_COCINA', '1111'),
    sala: code('CODIGO_SALA', '2222'),
    dueno: code('CODIGO_DUENO', '9999'),
  },
});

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
