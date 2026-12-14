import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';

export type LiveEvent =
  | { type: 'contribution.created'; area: string }
  | { type: 'contributions.changed' }
  | { type: 'catalog.changed' };

interface RealtimeInfo {
  url: string;
  anonKey: string;
  channel: string;
  event: string;
}

/** Cada cuánto se vuelve a pedir todo, por si un aviso se perdió (solo con la pantalla visible). */
const RESYNC_MS = 60_000;

/**
 * Escucha los cambios confirmados por el servidor:
 * - En internet, por Supabase Realtime (el servidor en Cloudflare no mantiene conexiones).
 * - En la PC, por SSE desde nuestro propio servidor.
 * Al (re)conectar, al volver a la app y cada minuto llama a onSync para recargar
 * todo desde la base: un celular que estuvo bloqueado se pone al día solo.
 */
export function useLive(onEvent: (e: LiveEvent) => void, onSync: () => void): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  const handlers = useRef({ onEvent, onSync });
  handlers.current = { onEvent, onSync };

  useEffect(() => {
    let closed = false;
    let stop: () => void = () => {};
    const sync = () => handlers.current.onSync();
    const event = (e: LiveEvent) => handlers.current.onEvent(e);

    (async () => {
      const realtime = await api
        .config()
        .then((c) => c.realtime as RealtimeInfo | null)
        .catch(() => null);
      if (closed) return;
      stop = realtime ? await listenSupabase(realtime, event, sync, setOnline) : listenSse(event, sync, setOnline);
      if (closed) stop();
    })();

    const visible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') sync();
    }, RESYNC_MS);
    const offline = () => setOnline(false);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', sync);
    window.addEventListener('offline', offline);
    return () => {
      closed = true;
      stop();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', offline);
    };
  }, []);

  return online;
}

function listenSse(onEvent: (e: LiveEvent) => void, onSync: () => void, setOnline: (v: boolean) => void) {
  const es = new EventSource(api.eventsUrl());
  es.onopen = () => {
    setOnline(true);
    onSync();
  };
  es.onerror = () => setOnline(false);
  es.onmessage = (e) => onEvent(JSON.parse(e.data) as LiveEvent);
  return () => es.close();
}

async function listenSupabase(
  info: RealtimeInfo,
  onEvent: (e: LiveEvent) => void,
  onSync: () => void,
  setOnline: (v: boolean) => void,
) {
  // Se carga solo cuando hace falta (en la PC no se usa).
  const { createClient } = await import('@supabase/supabase-js');
  const client = createClient(info.url, info.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const channel = client
    .channel(info.channel)
    .on('broadcast', { event: info.event }, ({ payload }) => onEvent(payload as LiveEvent))
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setOnline(true);
        onSync();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        setOnline(false);
      }
    });
  return () => {
    void client.removeChannel(channel);
  };
}
