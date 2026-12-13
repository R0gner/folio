import i18next, { type TFunction } from 'i18next';
import de from '@/i18n/de.json';
import en from '@/i18n/en.json';

/** A `t` with the real catalogs (plurals, interpolation), without the app's React/i18n setup. */
export async function translator(lng: 'en' | 'de'): Promise<TFunction> {
  const instance = i18next.createInstance();
  await instance.init({ lng, resources: { en: { translation: en }, de: { translation: de } }, interpolation: { escapeValue: false } });
  return instance.t;
}
