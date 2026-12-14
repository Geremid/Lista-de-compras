const time = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });

/** "10:32" si es hoy; "mié., 10 dic. · 10:32" si es de otro día. */
export function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? time.format(d) : `${day.format(d)} · ${time.format(d)}`;
}
