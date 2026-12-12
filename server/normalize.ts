/** "  Jamón  Inglés " -> "jamon ingles". Sirve para buscar y evitar productos duplicados. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Primera letra en mayúscula, el resto como lo escribió el trabajador. */
export function displayName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim();
  return clean.charAt(0).toLocaleUpperCase('es') + clean.slice(1);
}

/**
 * Convierte "1,5" o 1.5 en milésimas enteras (1500). Guardar enteros evita
 * errores de redondeo al sumar aportes (0.1 + 0.2). Devuelve null si no es válido.
 */
export function parseQuantityMilli(raw: unknown): number | null {
  let value: number;
  if (typeof raw === 'number') value = raw;
  else if (typeof raw === 'string' && /^\s*\d+([.,]\d+)?\s*$/.test(raw)) value = Number(raw.trim().replace(',', '.'));
  else return null;
  if (!Number.isFinite(value)) return null;
  const milli = Math.round(value * 1000);
  if (milli <= 0 || milli > 100_000_000) return null;
  return milli;
}
