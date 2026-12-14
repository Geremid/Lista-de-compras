import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.ts';
import { openConfiguredDb, readConfig } from './config.ts';

/**
 * Función de Vercel: atiende todas las rutas /api/*. Cada instancia abre la base
 * una sola vez (y aplica migraciones si faltan) y la reutiliza entre peticiones.
 */
let ready: Promise<ReturnType<typeof createApp>['app']> | undefined;

function getApp() {
  ready ??= (async () => {
    const config = readConfig();
    if (!config.databaseUrl) throw new Error('Falta DATABASE_URL en las variables de entorno de Vercel.');
    const db = await openConfiguredDb(config);
    return createApp(db, config).app;
  })();
  // Si falla (p. ej. la base no responde), la próxima petición lo reintenta.
  ready.catch(() => (ready = undefined));
  return ready;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await getApp();
    app(req as never, res as never);
  } catch (err) {
    console.error(err);
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'El servidor no pudo conectarse a la base de datos.' }));
  }
}
