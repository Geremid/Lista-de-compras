/**
 * Explica por qué falló la conexión, sin revelar la contraseña: se borra de la
 * respuesta cualquier parte de DATABASE_URL antes de mostrar el mensaje.
 */
export function describeDbError(err: unknown, url: string) {
  const e = (err ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : 'desconocido';
  let detail = typeof e.message === 'string' ? e.message : String(err);
  const secrets = [url];
  try {
    const parsed = new URL(url);
    if (parsed.password) secrets.push(parsed.password, decodeURIComponent(parsed.password));
  } catch {
    // dirección inválida: igual se borra completa
  }
  for (const secret of secrets) if (secret) detail = detail.split(secret).join('***');
  detail = detail.replace(/\/\/[^\s/@]*@/g, '//***@').slice(0, 300);

  const text = `${code} ${detail}`.toLowerCase();
  const hint =
    code === '28P01' || text.includes('password authentication failed')
      ? 'La contraseña de DATABASE_URL no coincide con la de Supabase.'
      : text.includes('tenant or user not found')
        ? 'El usuario de DATABASE_URL no corresponde al proyecto: copia de nuevo la dirección del Transaction pooler.'
        : text.includes('invalid url') || code === 'ERR_INVALID_URL'
          ? 'DATABASE_URL no es una dirección válida: revisa que no tenga espacios, corchetes ni símbolos en la contraseña.'
          : text.includes('ssl')
            ? 'Supabase pide conexión cifrada (SSL).'
            : code === 'CONNECT_TIMEOUT' || text.includes('timeout')
              ? 'Supabase no respondió a tiempo: revisa que el proyecto no esté pausado.'
              : text.includes('enotfound') || text.includes('getaddrinfo')
                ? 'No se encontró el servidor de DATABASE_URL: revisa la parte después de la @.'
                : 'Revisa DATABASE_URL en Settings → Variables and Secrets.';
  return { code, detail, hint };
}
