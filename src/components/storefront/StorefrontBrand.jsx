import { Link } from 'react-router-dom';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import { resolveOfficeBrand } from '../../lib/branding/officeBrand.js';
import OfficeLogoMark from '../branding/OfficeLogoMark.jsx';
import { usePreviewDesignMode } from './preview/PreviewDesignMode.jsx';

export default function StorefrontBrand({ siteAppearance, variant = 'dark', className = '' }) {
  const preview = usePreviewDesignMode();
  const isDark = variant === 'dark';
  const brand = resolveOfficeBrand(siteAppearance);
  const logoUrl = brand.hasLogo ? resolveSiteAssetUrl(brand.logoUrl) : '';
  const isGeneric = !brand.displayName;
  const name = brand.displayName || brand.name || '';
  const tagline = String(brand.tagline || '').trim();

  return (
    <Link
      to="/"
      id="pdw-brand"
      data-pdw-brand=""
      data-pdw-block={preview?.enabled ? '1' : undefined}
      className={`group inline-flex items-center gap-2.5 shrink-0 transition-opacity hover:opacity-95${
        preview?.enabled ? ' pdw-click-block' : ''
      } ${className}`}
      aria-label={name}
      onClick={(e) => {
        if (!preview?.enabled || !preview.openBlock) return;
        e.preventDefault();
        e.stopPropagation();
        preview.openBlock({
          sectionId: 'branding',
          instanceId: 'bus-brand',
          title: name || 'Μάρκα',
        });
      }}
    >
      {logoUrl ? (
        <>
          <OfficeLogoMark
            src={logoUrl}
            alt=""
            appearance={siteAppearance}
            className="shrink-0"
          />
          {brand.showName && (
            <span className="min-w-0">
              <span
                className={`sf-brand-name min-w-0 truncate font-bold text-[17px] leading-none tracking-[-0.02em] block ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {brand.displayName}
              </span>
              {tagline ? (
                <span
                  className={`mt-1 block truncate text-[10px] font-semibold tracking-[0.04em] ${
                    isDark ? 'text-white/55' : 'text-slate-500'
                  }`}
                >
                  {tagline}
                </span>
              ) : null}
            </span>
          )}
        </>
      ) : (
        <>
          <span
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[12px] text-[15px] font-bold tracking-tight shadow-[0_8px_20px_rgba(15,23,42,0.18)] ring-1 ring-black/5 transition-transform duration-300 group-hover:scale-[1.03] ${
              isDark
                ? 'bg-gradient-to-br from-sky-400 via-cyan-500 to-teal-700 text-white'
                : 'bg-gradient-to-br from-sky-500 via-cyan-600 to-teal-800 text-white'
            }`}
            aria-hidden
          >
            <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.35),transparent_55%)]" />
            <span className="relative">{(name || ' ').charAt(0).toUpperCase()}</span>
          </span>
          <span className="min-w-0">
            <span
              className={`sf-brand-name block truncate text-[17px] font-bold leading-none tracking-[-0.02em] ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {name || '\u00a0'}
            </span>
            {isGeneric && name ? (
              <span
                className={`sf-brand-subtitle mt-1 block text-[10px] font-semibold uppercase tracking-[0.08em] ${
                  isDark ? 'text-white/55' : 'text-slate-500'
                }`}
              >
                Ταξιδιωτικό γραφείο
              </span>
            ) : null}
          </span>
        </>
      )}
    </Link>
  );
}
