const translationMemCache = new Map<string, string[]>();

export async function translateLyricLines(
  lines: string[],
  targetLang = 'es',
  signal?: AbortSignal
): Promise<string[]> {
  if (!lines.length) return [];
  const key = `${targetLang}::${lines.length}::${lines.slice(0, 4).join('|')}`;
  const cached = translationMemCache.get(key);
  if (cached && cached.length === lines.length) return cached;

  const backendUrl =
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000');

  try {
    const res = await fetch(`${backendUrl}/api/lyrics/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lines, target: targetLang }),
      signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { translations?: string[] };
    if (Array.isArray(data.translations) && data.translations.length === lines.length) {
      if (translationMemCache.size >= 40) {
        const oldest = translationMemCache.keys().next().value;
        if (oldest) translationMemCache.delete(oldest);
      }
      translationMemCache.set(key, data.translations);
      return data.translations;
    }
    return [];
  } catch {
    return [];
  }
}
