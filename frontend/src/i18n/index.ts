import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { formatCount } from '@/lib/format';
import en from './en.json';
import de from './de.json';

const STORAGE_KEY = 'folio.language';

function getInitialLanguage(): 'en' | 'de' {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'de') return saved;
  } catch {
    // ignore storage errors
  }
  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('de')) {
    return 'de';
  }
  return 'en';
}

// Screen readers, hyphenation and browser translation read the document language.
i18n.on('languageChanged', (lng) => {
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
});

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    de: { translation: de },
  },
  lng: getInitialLanguage(),
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
    // Every number in a text gets its thousands separators; a year has none.
    alwaysFormat: true,
    format: (value: unknown, _format, lng, options) =>
      typeof value === 'number' && options?.interpolationkey !== 'year' ? formatCount(value, lng === 'de' ? 'de' : 'en') : (value as string),
  },
});

export function setAppLanguage(lang: 'en' | 'de'): void {
  void i18n.changeLanguage(lang);
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore
  }
}

export default i18n;
