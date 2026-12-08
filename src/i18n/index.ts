import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import es from './locales/es.json';
import en from './locales/en.json';
import { EXTRA_LOCALE_RESOURCES } from './locales/extraLocales';

export type SupportedLocale =
  | 'es'
  | 'en'
  | 'pt'
  | 'fr'
  | 'de'
  | 'it'
  | 'ja'
  | 'ko'
  | 'ru'
  | 'tr'
  | 'hi'
  | 'vi'
  | 'zh';

export const SUPPORTED_LANGUAGES: ReadonlyArray<{ id: SupportedLocale; label: string; native: string }> = [
  { id: 'es', label: 'ES', native: 'Español' },
  { id: 'en', label: 'EN', native: 'English' },
  { id: 'pt', label: 'PT', native: 'Português' },
  { id: 'fr', label: 'FR', native: 'Français' },
  { id: 'de', label: 'DE', native: 'Deutsch' },
  { id: 'it', label: 'IT', native: 'Italiano' },
  { id: 'ja', label: 'JA', native: '日本語' },
  { id: 'ko', label: 'KO', native: '한국어' },
  { id: 'ru', label: 'RU', native: 'Русский' },
  { id: 'tr', label: 'TR', native: 'Türkçe' },
  { id: 'hi', label: 'HI', native: 'हिन्दी' },
  { id: 'vi', label: 'VI', native: 'Tiếng Việt' },
  { id: 'zh', label: 'ZH', native: '简体中文' },
];

const STORAGE_KEY = 'aura3d_locale';

const VALID_LOCALES = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.id));

const getInitialLanguage = (): SupportedLocale => {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && VALID_LOCALES.has(saved)) return saved as SupportedLocale;
    const nav = (navigator.language || '').slice(0, 2).toLowerCase();
    if (VALID_LOCALES.has(nav)) return nav as SupportedLocale;
  }
  return 'es';
};

i18n.use(initReactI18next).init({
  resources: {
    es: { translation: es },
    en: { translation: en },
    pt: { translation: EXTRA_LOCALE_RESOURCES.pt },
    fr: { translation: EXTRA_LOCALE_RESOURCES.fr },
    de: { translation: EXTRA_LOCALE_RESOURCES.de },
    it: { translation: EXTRA_LOCALE_RESOURCES.it },
    ja: { translation: EXTRA_LOCALE_RESOURCES.ja },
    ko: { translation: EXTRA_LOCALE_RESOURCES.ko },
    ru: { translation: EXTRA_LOCALE_RESOURCES.ru },
    tr: { translation: EXTRA_LOCALE_RESOURCES.tr },
    hi: { translation: EXTRA_LOCALE_RESOURCES.hi },
    vi: { translation: EXTRA_LOCALE_RESOURCES.vi },
    zh: { translation: EXTRA_LOCALE_RESOURCES.zh },
  },
  lng: getInitialLanguage(),
  fallbackLng: 'es',
  interpolation: {
    escapeValue: false, // React already escapes XSS
  },
});

export const getCurrentLocale = (): SupportedLocale => {
  const cur = (i18n.language || 'es').slice(0, 2).toLowerCase();
  return VALID_LOCALES.has(cur) ? (cur as SupportedLocale) : 'es';
};

export const changeLanguage = (lang: SupportedLocale) => {
  i18n.changeLanguage(lang);
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, lang);
    document.documentElement.lang = lang;
  }
};

export default i18n;
