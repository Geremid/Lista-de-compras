import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';

export type LiveEvent = { type: 'contribution.created'; area: string } | { type: 'contributions.changed' } | { type: 'catalog.changed' };

/**
 * Escucha los cambios confirmados por el servidor. Al (re)conectar llama a onSync
 * para recargar todo desde la base, así la pantalla coincide con ella tras un corte.
 */
export function useLive(onEvent: (e: LiveEvent) => void, onSync: () => void): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  const handlers = useRef({ onEvent, onSync });
  handlers.current = { onEvent, onSync };

  useEffect(() => {
    const es = new EventSource(api.eventsUrl());
    es.onopen = () => {
      setOnline(true);
      handlers.current.onSync();
    };
    es.onerror = () => setOnline(false);
    es.onmessage = (e) => handlers.current.onEvent(JSON.parse(e.data) as LiveEvent);
    const offline = () => setOnline(false);
    window.addEventListener('offline', offline);
    return () => {
      es.close();
      window.removeEventListener('offline', offline);
    };
  }, []);

  return online;
}
