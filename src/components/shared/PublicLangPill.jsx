import { useRentLang } from '../../hooks/useRentLang.js';
import '../../styles/public-lang-pill.css';

/**
 * Shared ΕΛ / EN pill — same control as rent guest header.
 * variant: "light" | "dark" | "rent" (default rent styles)
 */
export default function PublicLangPill({ variant = 'rent', className = '' } = {}) {
  const { lang, setLang, t } = useRentLang();
  const rootClass = [
    'public-lang-pill',
    variant === 'dark' ? 'public-lang-pill--dark' : '',
    variant === 'light' ? 'public-lang-pill--light' : '',
    variant === 'rent' ? 'public-lang-pill--rent rent-top-lang' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootClass} role="group" aria-label={t('language')}>
      <button
        type="button"
        className={lang !== 'en' ? 'is-active' : ''}
        aria-pressed={lang !== 'en'}
        onClick={() => setLang('el')}
      >
        ΕΛ
      </button>
      <button
        type="button"
        className={lang === 'en' ? 'is-active' : ''}
        aria-pressed={lang === 'en'}
        onClick={() => setLang('en')}
      >
        EN
      </button>
    </div>
  );
}
