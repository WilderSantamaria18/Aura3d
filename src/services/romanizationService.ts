/**
 * romanizationService.ts — Romanization & Furigana Service
 *
 * Provides Japanese romaji conversion and furigana parsing.
 * Features:
 *  - Lazy dictionary loading (only initialized when mode !== 'off')
 *  - High-performance memoization cache per line
 *  - Fast fallback with wanakana for kana conversion
 */

import * as wanakana from 'wanakana';
import type { RomanizationMode } from '../types/lyrics';

export interface FuriganaSegment {
  kanji: string;
  reading: string;
}

export interface RomanizeResult {
  original: string;
  romanized?: string;
  furigana?: FuriganaSegment[];
}

const cache = new Map<string, RomanizeResult>();

// ── Hangul (Korean) Revised Romanization (zero-dependency, O(n)) ──────────
const HANGUL_INITIALS = [
  'g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's',
  'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h',
];
const HANGUL_VOWELS = [
  'a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa',
  'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i',
];
const HANGUL_FINALS = [
  '', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'l', 'l', 'l', 'l', 'l',
  'l', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't',
];

const CYRILLIC_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye',
};

const HANGUL_RE = /[\uAC00-\uD7A3]/;
const JAPANESE_RE = /[\u3040-\u30FF\u4E00-\u9FFF]/;
const CYRILLIC_RE = /[\u0400-\u04FF]/;

function romanizeHangul(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const idx = code - 0xac00;
      const initial = Math.floor(idx / 588);
      const vowel = Math.floor((idx % 588) / 28);
      const final = idx % 28;
      out += HANGUL_INITIALS[initial] + HANGUL_VOWELS[vowel] + HANGUL_FINALS[final];
    } else {
      out += text[i];
    }
  }
  return out;
}

function romanizeCyrillic(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const lower = ch.toLowerCase();
    const mapped = CYRILLIC_MAP[lower];
    if (mapped !== undefined) {
      out += ch !== lower && mapped ? mapped[0].toUpperCase() + mapped.slice(1) : mapped;
    } else {
      out += ch;
    }
  }
  return out;
}

let kuroshiroInstance: any = null;
let isInitializing = false;
let initPromise: Promise<void> | null = null;

/**
 * Lazy-initializes Kuroshiro with KuromojiAnalyzer on demand.
 */
export const initRomanization = async (): Promise<void> => {
  if (kuroshiroInstance) return;
  if (initPromise) return initPromise;

  isInitializing = true;
  initPromise = (async () => {
    try {
      // Dynamic import to keep initial bundle ultra-lightweight
      const { default: Kuroshiro } = await import('kuroshiro');
      const { default: KuromojiAnalyzer } = await import('kuroshiro-analyzer-kuromoji');

      const kuro = new Kuroshiro();
      await kuro.init(new KuromojiAnalyzer());
      kuroshiroInstance = kuro;
    } catch (err) {
      console.warn('[RomanizationService] Kuromoji dictionary load deferred or failed, falling back to Wanakana:', err);
    } finally {
      isInitializing = false;
    }
  })();

  return initPromise;
};

/**
 * Romanizes or adds furigana to a single line of lyrics.
 * Results are cached in memory.
 */
export const romanizeLine = async (
  text: string,
  mode: RomanizationMode,
  _language = 'auto'
): Promise<RomanizeResult> => {
  if (!text || mode === 'off') {
    return { original: text };
  }

  const hasHangul = HANGUL_RE.test(text);
  const hasJapanese = JAPANESE_RE.test(text);
  const hasCyrillic = CYRILLIC_RE.test(text);

  // Líneas puramente latinas (inglés, español, etc.) no necesitan romanización redundante
  if (!hasHangul && !hasJapanese && !hasCyrillic) {
    return { original: text };
  }

  const cacheKey = `${mode}:${text}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  // Coreano (K-Pop / Hangul) y Cirílico: conversión instantánea sin dependencias pesadas
  if (mode === 'romaji' && (hasHangul || hasCyrillic) && !hasJapanese) {
    let romanized = text;
    if (hasHangul) romanized = romanizeHangul(romanized);
    if (hasCyrillic) romanized = romanizeCyrillic(romanized);
    const result: RomanizeResult = { original: text, romanized };
    cache.set(cacheKey, result);
    return result;
  }

  // If mode is romaji, wanakana / kuroshiro for Japanese
  if (mode === 'romaji' && hasJapanese) {
    let romaji = '';
    if (kuroshiroInstance) {
      try {
        romaji = await kuroshiroInstance.convert(text, { to: 'romaji', mode: 'spaced' });
      } catch {
        romaji = wanakana.toRomaji(text);
      }
    } else {
      romaji = wanakana.toRomaji(text);
      // Trigger lazy init in background
      if (!isInitializing && !kuroshiroInstance) {
        initRomanization().catch(() => {});
      }
    }

    const result: RomanizeResult = { original: text, romanized: romaji };
    cache.set(cacheKey, result);
    return result;
  }

  // Furigana mode: requires Kuroshiro furigana mode (ruby tags)
  if (mode === 'furigana') {
    if (!kuroshiroInstance) {
      await initRomanization();
    }

    if (kuroshiroInstance) {
      try {
        // Kuroshiro furigana returns HTML <ruby>kanji<rp>(</rp><rt>reading</rt><rp>)</rp></ruby>
        const rubyHtml: string = await kuroshiroInstance.convert(text, {
          to: 'hiragana',
          mode: 'furigana',
        });

        // Parse into structured segments
        const segments: FuriganaSegment[] = [];
        const rubyRegex = /<ruby>(.*?)<rp>\(<\/rp><rt>(.*?)<\/rt><rp>\)<\/rp><\/ruby>/g;
        let lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = rubyRegex.exec(rubyHtml)) !== null) {
          if (match.index > lastIndex) {
            const plain = rubyHtml.substring(lastIndex, match.index).replace(/<[^>]+>/g, '');
            if (plain) segments.push({ kanji: plain, reading: '' });
          }
          segments.push({ kanji: match[1], reading: match[2] });
          lastIndex = rubyRegex.lastIndex;
        }

        if (lastIndex < rubyHtml.length) {
          const remaining = rubyHtml.substring(lastIndex).replace(/<[^>]+>/g, '');
          if (remaining) segments.push({ kanji: remaining, reading: '' });
        }

        const result: RomanizeResult = {
          original: text,
          furigana: segments.length > 0 ? segments : [{ kanji: text, reading: '' }],
        };
        cache.set(cacheKey, result);
        return result;
      } catch {
        const fallback: RomanizeResult = { original: text };
        cache.set(cacheKey, fallback);
        return fallback;
      }
    }
  }

  return { original: text };
};

/**
 * Clears the romanization cache
 */
export const clearRomanizationCache = (): void => {
  cache.clear();
};
