import { openDb, type Db } from './db.ts';
import type { AppConfig } from './app.ts';

/**
 * Configuración desde variables de entorno (.env en la PC, panel de Cloudflare en internet).
 * - DATABASE_URL: base de Supabase. Sin ella se usa PGlite en DATA_DIR (data/pglite).
 * - SUPABASE_URL y SUPABASE_ANON_KEY: avisos en vivo con Supabase Realtime.
 * - CODIGO_PANEL: contraseña del Panel de Compras (000 si no se indica).
 */
export function readConfig(env = process.env): AppConfig & { databaseUrl?: string; dataDir: string } {
  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const anonKey = env.SUPABASE_ANON_KEY?.trim();
  return {
    ownerCode: env.CODIGO_PANEL || '000',
    realtime: supabaseUrl && anonKey ? { url: supabaseUrl, anonKey } : null,
    databaseUrl: env.DATABASE_URL?.trim() || undefined,
    dataDir: env.DATA_DIR || 'data/pglite',
  };
}

export function openConfiguredDb(config: ReturnType<typeof readConfig>): Promise<Db> {
  return config.databaseUrl ? openDb({ url: config.databaseUrl }) : openDb({ dir: config.dataDir });
}

/** Describe la base sin mostrar la contraseña de la URL. */
export function describeDb(config: ReturnType<typeof readConfig>): string {
  if (!config.databaseUrl) return `PGlite en ${config.dataDir}`;
  try {
    const u = new URL(config.databaseUrl);
    return `Postgres en ${u.hostname}`;
  } catch {
    return 'Postgres';
  }
}
