const translationMemCache = new Map<string, string[]>();
const STORAGE_PREFIX = 'aura3d_lyrics_tr_v2_';
const MAX_PERSISTED_KEYS = 24;

function buildCacheKey(lines: string[], targetLang: string): string {
  const sample = lines
    .filter((l) => l.trim().length > 0)
    .slice(0, 6)
    .map((l) => l.trim().toLowerCase())
    .join('|');
  // Hash FNV-1a compacto para evitar claves enormes en localStorage
  let hash = 2166136261;
  const full = `${targetLang}::${lines.length}::${sample}`;
  for (let i = 0; i < full.length; i++) {
    hash ^= full.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${targetLang}_${lines.length}_${(hash >>> 0).toString(36)}`;
}

function readPersisted(key: string, expectedLen: number): string[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lines?: unknown };
    if (Array.isArray(parsed.lines) && parsed.lines.length === expectedLen) {
      return parsed.lines.map((v) => (typeof v === 'string' ? v : ''));
    }
  } catch {
    /* ignorar */
  }
  return null;
}

function writePersisted(key: string, translations: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const indexKey = `${STORAGE_PREFIX}index`;
    const rawIdx = localStorage.getItem(indexKey);
    const list: string[] = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
    const nextList = [key, ...list.filter((k) => k !== key)];
    while (nextList.length > MAX_PERSISTED_KEYS) {
      const removed = nextList.pop();
      if (removed) localStorage.removeItem(STORAGE_PREFIX + removed);
    }
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify({ lines: translations, ts: Date.now() }));
    localStorage.setItem(indexKey, JSON.stringify(nextList));
  } catch {
    /* cuota llena o navegación privada */
  }
}

export async function translateLyricLines(
  lines: string[],
  targetLang = 'es',
  signal?: AbortSignal
): Promise<string[]> {
  if (!lines.length) return [];
  const key = buildCacheKey(lines, targetLang);
  const cached = translationMemCache.get(key);
  if (cached && cached.length === lines.length) return cached;

  const persisted = readPersisted(key, lines.length);
  if (persisted) {
    translationMemCache.set(key, persisted);
    return persisted;
  }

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
      // Garantizar supresión de líneas idénticas incluso si provienen de un backend antiguo
      const normalized = data.translations.map((tr, i) => {
        const cleaned = typeof tr === 'string' ? tr.trim() : '';
        if (!cleaned) return '';
        if (cleaned.toLowerCase() === (lines[i] || '').trim().toLowerCase()) return '';
        return cleaned;
      });
      if (translationMemCache.size >= 40) {
        const oldest = translationMemCache.keys().next().value;
        if (oldest) translationMemCache.delete(oldest);
      }
      translationMemCache.set(key, normalized);
      writePersisted(key, normalized);
      return normalized;
    }
    return [];
  } catch {
    return [];
  }
}
