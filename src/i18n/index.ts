import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import es from './locales/es.json';
import en from './locales/en.json';

export type SupportedLocale = 'es' | 'en' | 'pt' | 'fr' | 'de' | 'it' | 'ja' | 'ko';

export const SUPPORTED_LANGUAGES: ReadonlyArray<{ id: SupportedLocale; label: string; native: string }> = [
  { id: 'es', label: 'ES', native: 'Español' },
  { id: 'en', label: 'EN', native: 'English' },
  { id: 'pt', label: 'PT', native: 'Português' },
  { id: 'fr', label: 'FR', native: 'Français' },
  { id: 'de', label: 'DE', native: 'Deutsch' },
  { id: 'it', label: 'IT', native: 'Italiano' },
  { id: 'ja', label: 'JA', native: '日本語' },
  { id: 'ko', label: 'KO', native: '한국어' },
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
    pt: { translation: { ...es, controls: { ...es.controls, play: 'Iniciar reprodução', pause: 'Pausar' } } },
    fr: { translation: { ...en, controls: { ...en.controls, play: 'Lire', pause: 'Pause' } } },
    de: { translation: { ...en, controls: { ...en.controls, play: 'Abspielen', pause: 'Pause' } } },
    it: { translation: { ...es, controls: { ...es.controls, play: 'Riproduci', pause: 'Pausa' } } },
    ja: { translation: { ...en, controls: { ...en.controls, play: '再生', pause: '一時停止' } } },
    ko: { translation: { ...en, controls: { ...en.controls, play: '재생', pause: '일시정지' } } },
  },
  lng: getInitialLanguage(),
  fallbackLng: 'es',
  interpolation: {
    escapeValue: false, // React already escapes XSS
  },
});

export const changeLanguage = (lang: SupportedLocale) => {
  i18n.changeLanguage(lang);
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, lang);
    document.documentElement.lang = lang;
  }
};

export default i18n;
