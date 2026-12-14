import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { describeDb, openConfiguredDb, readConfig } from './config.ts';

// Servidor para la PC (npm run dev / npm start). En internet se usa server/worker.ts (Cloudflare).
const port = Number(process.env.API_PORT ?? 3001);
const config = readConfig();
const db = await openConfiguredDb(config);
const { app } = createApp(db, config);

// Si existe la web compilada (npm run build), este mismo servidor la entrega.
const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile('index.html', { root: dist }));
}

app.listen(port, (err) => {
  if (err) throw err;
  const live = config.realtime ? 'Supabase Realtime' : 'SSE local';
  console.log(`API lista en http://localhost:${port} (base: ${describeDb(config)}; avisos: ${live})`);
});
