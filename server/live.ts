import { EventEmitter } from 'node:events';
import type { LiveEvent } from './http.ts';

/** Canal de Supabase Realtime por el que viajan los avisos. */
export const REALTIME_CHANNEL = 'pedidos';
export const REALTIME_EVENT = 'cambio';

export interface RealtimeConfig {
  /** URL del proyecto, p. ej. https://abcd.supabase.co */
  url: string;
  /** Clave pública (anon / publishable). Es pública: también la usa el navegador. */
  anonKey: string;
}

/**
 * Avisa a las pantallas abiertas que algo cambió. Los avisos no llevan datos:
 * cada pantalla vuelve a pedirlos a la API con su propia sesión.
 * - En la PC: por SSE (/api/events), con un EventEmitter en memoria.
 * - En Vercel: por Supabase Realtime (broadcast), porque allí no hay un servidor
 *   encendido que mantenga conexiones abiertas.
 */
export function createNotifier(realtime: RealtimeConfig | null) {
  const bus = new EventEmitter();
  bus.setMaxListeners(0);

  async function emit(event: LiveEvent): Promise<void> {
    bus.emit('event', event);
    if (!realtime) return;
    try {
      // Se espera la respuesta: en Vercel la función se congela al terminar la petición.
      const res = await fetch(`${realtime.url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          apikey: realtime.anonKey,
          authorization: `Bearer ${realtime.anonKey}`,
        },
        body: JSON.stringify({
          messages: [{ topic: REALTIME_CHANNEL, event: REALTIME_EVENT, payload: event }],
        }),
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) console.error('Aviso en vivo rechazado por Supabase:', res.status, await res.text());
    } catch (err) {
      // Un aviso perdido no rompe nada: las pantallas se resincronizan solas.
      console.error('No se pudo enviar el aviso en vivo:', err);
    }
  }

  return { bus, emit };
}
