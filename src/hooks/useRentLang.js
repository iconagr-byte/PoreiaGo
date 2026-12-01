import { useEffect, useState } from 'react';
import {
  getRentLang,
  setRentLang,
  subscribeRentLang,
  t as rentT,
  rentDateLocale,
} from '../lib/rental/rentI18n.js';

/** Reactive EL/EN for public website + rent surfaces. */
export function useRentLang() {
  const [lang, setLang] = useState(() => getRentLang());

  useEffect(() => subscribeRentLang(setLang), []);

  return {
    lang,
    isEn: lang === 'en',
    setLang: (next) => setRentLang(next),
    t: (key, vars) => rentT(key, lang, vars),
    dateLocale: rentDateLocale(lang),
  };
}
