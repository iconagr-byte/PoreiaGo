import { useEffect, useMemo, useState } from 'react';
import PageDesignLivePreview from './PageDesignLivePreview.jsx';

const LAYOUT_KEY = 'poreiago_page_design_layout_mode';
const VIEWPORT_KEY = 'poreiago_page_design_viewport';
const SPLIT_MIN = 1100;

const VIEWPORTS = [
  { id: 'desktop', label: 'Desktop', icon: 'desktop_windows' },
  { id: 'tablet', label: 'Tablet', icon: 'tablet_mac' },
  { id: 'phone', label: 'Mobile', icon: 'smartphone' },
];

function readLayoutMode() {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    if (v === 'preview') return 'preview';
    if (v === 'editor' || v === 'split') return 'split';
  } catch {
    /* ignore */
  }
  if (typeof window !== 'undefined' && window.matchMedia(`(min-width: ${SPLIT_MIN}px)`).matches) {
    return 'split';
  }
  return 'editor';
}

function readViewport() {
  try {
    const v = localStorage.getItem(VIEWPORT_KEY);
    if (v === 'desktop' || v === 'tablet' || v === 'phone') return v;
  } catch {
    /* ignore */
  }
  return 'desktop';
}

function useWideEnoughForSplit() {
  const [wide, setWide] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia(`(min-width: ${SPLIT_MIN}px)`).matches
      : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia(`(min-width: ${SPLIT_MIN}px)`);
    const onChange = () => setWide(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return wide;
}

function pagePillLabel(designPage, activePageMeta) {
  if (designPage === 'rent') return 'Σελίδα /rent';
  if (designPage === 'wallet') return 'My Wallet';
  return activePageMeta?.title || 'Αρχική';
}

export default function PageDesignWizardShell({
  designPage,
  activePageMeta,
  canSwitchPages,
  availablePages,
  navSections,
  section,
  onSelectPage,
  onSelectSection,
  onOpenMenu,
  previewTo,
  previewLabel,
  previewSrc,
  previewPathLabel,
  brandName,
  openSiteHref,
  copyLinkHref,
  saving = false,
  dirty = false,
  onSave,
  previewRefreshToken = 0,
  children,
}) {
  const [layoutMode, setLayoutMode] = useState(readLayoutMode);
  const [viewport, setViewport] = useState(readViewport);
  const [copied, setCopied] = useState(false);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [narrowPreviewOpen, setNarrowPreviewOpen] = useState(false);
  const wideEnough = useWideEnoughForSplit();

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, layoutMode);
    } catch {
      /* ignore */
    }
  }, [layoutMode]);

  useEffect(() => {
    try {
      localStorage.setItem(VIEWPORT_KEY, viewport);
    } catch {
      /* ignore */
    }
  }, [viewport]);

  useEffect(() => {
    if (!pageMenuOpen) return undefined;
    const onDoc = (e) => {
      if (!e.target?.closest?.('.page-design-wizard__page-switch')) setPageMenuOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [pageMenuOpen]);

  const effectiveLayout = useMemo(() => {
    if (layoutMode === 'split' && !wideEnough) return 'editor';
    return layoutMode;
  }, [layoutMode, wideEnough]);

  const wantsSplitButNarrow = layoutMode === 'split' && !wideEnough;
  const showPreview =
    effectiveLayout === 'split' ||
    effectiveLayout === 'preview' ||
    (wantsSplitButNarrow && narrowPreviewOpen);
  const showEditor = effectiveLayout !== 'preview';
  const titleBrand = (brandName || '').trim();
  const pillLabel = pagePillLabel(designPage, activePageMeta);

  const copyLink = async () => {
    const href =
      copyLinkHref ||
      (typeof window !== 'undefined'
        ? `${window.location.origin}${String(openSiteHref || previewTo || '/').split('?')[0]}`
        : '');
    if (!href) return;
    try {
      await navigator.clipboard?.writeText(href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  };

  const iframeSrc =
    previewSrc ||
    (designPage === 'rent'
      ? '/rent?preview=1'
      : designPage === 'wallet'
        ? '/wallet?preview=1'
        : '/storefront?preview=1');

  const toggleFullPreview = () => {
    if (effectiveLayout === 'preview') {
      setLayoutMode(wideEnough ? 'split' : 'editor');
      setNarrowPreviewOpen(false);
      return;
    }
    setLayoutMode('preview');
    setNarrowPreviewOpen(false);
  };

  return (
    <div
      className={[
        'page-design-wizard__studio',
        `is-layout-${effectiveLayout}`,
        wantsSplitButNarrow ? 'is-narrow-split' : '',
        narrowPreviewOpen ? 'is-narrow-preview-open' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <header className="page-design-wizard__toolbar">
        <div className="page-design-wizard__toolbar-left">
          <button
            type="button"
            className="page-design-wizard__icon-btn"
            onClick={() => onOpenMenu?.()}
            title="Μενού ρυθμίσεων"
            aria-label="Άνοιγμα μενού ρυθμίσεων"
          >
            <span className="material-symbols-outlined text-[20px]">menu</span>
          </button>

          {canSwitchPages ? (
            <div className="page-design-wizard__page-switch">
              <button
                type="button"
                className="page-design-wizard__page-pill"
                aria-haspopup="listbox"
                aria-expanded={pageMenuOpen}
                onClick={() => setPageMenuOpen((v) => !v)}
              >
                <span className="page-design-wizard__live-dot" aria-hidden />
                <span className="page-design-wizard__pill-label">{pillLabel}</span>
                {titleBrand ? (
                  <span className="page-design-wizard__pill-office" title={titleBrand}>
                    {titleBrand}
                  </span>
                ) : null}
                <span className="page-design-wizard__live-text">LIVE</span>
                <span className="material-symbols-outlined text-[18px]">expand_more</span>
              </button>
              {pageMenuOpen ? (
                <div className="page-design-wizard__page-menu" role="listbox" aria-label="Σελίδα προς σχεδιασμό">
                  {availablePages.map((p) => {
                    const active = designPage === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`page-design-wizard__page-option${active ? ' is-active' : ''}`}
                        onClick={() => {
                          onSelectPage(p.id);
                          setPageMenuOpen(false);
                        }}
                      >
                        <span className="material-symbols-outlined text-[18px]">{p.icon}</span>
                        <span className="min-w-0 flex-1 truncate">{p.title || p.label}</span>
                        {active ? (
                          <span className="material-symbols-outlined text-[16px] text-emerald-600">check</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="page-design-wizard__page-pill is-static">
              <span className="page-design-wizard__live-dot" aria-hidden />
              <span className="page-design-wizard__pill-label">{pillLabel}</span>
              {titleBrand ? (
                <span className="page-design-wizard__pill-office" title={titleBrand}>
                  {titleBrand}
                </span>
              ) : null}
              <span className="page-design-wizard__live-text">LIVE</span>
            </div>
          )}
        </div>

        <div className="page-design-wizard__toolbar-center">
          <div className="page-design-wizard__viewport-toggle" role="group" aria-label="Συσκευή προεπισκόπησης">
            {VIEWPORTS.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`page-design-wizard__vp-btn${viewport === v.id ? ' is-active' : ''}`}
                aria-pressed={viewport === v.id}
                aria-label={v.label}
                title={v.label}
                onClick={() => setViewport(v.id)}
              >
                <span className="material-symbols-outlined text-[18px]">{v.icon}</span>
                <span className="page-design-wizard__vp-label">{v.label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`page-design-wizard__ghost-btn page-design-wizard__icon-util${
              effectiveLayout === 'preview' ? ' is-active' : ''
            }`}
            onClick={toggleFullPreview}
            aria-pressed={effectiveLayout === 'preview'}
            aria-label={effectiveLayout === 'preview' ? 'Επεξεργασία' : 'Πλήρης προεπισκόπηση'}
            title={effectiveLayout === 'preview' ? 'Επεξεργασία' : 'Πλήρης προεπισκόπηση'}
          >
            <span className="material-symbols-outlined text-[18px]">
              {effectiveLayout === 'preview' ? 'edit' : 'open_in_full'}
            </span>
            <span className="page-design-wizard__util-label">
              {effectiveLayout === 'preview' ? 'Επεξεργασία' : 'Προεπισκόπηση'}
            </span>
          </button>
        </div>

        <div className="page-design-wizard__toolbar-actions">
          <button
            type="button"
            className="page-design-wizard__ghost-btn page-design-wizard__icon-util"
            onClick={copyLink}
            aria-label={copied ? 'Αντιγράφηκε' : 'Αντιγραφή link'}
            title="Αντιγραφή link"
          >
            <span className="material-symbols-outlined text-[18px]">{copied ? 'check' : 'link'}</span>
            <span className="page-design-wizard__util-label">{copied ? 'Αντιγράφηκε' : 'Αντιγραφή link'}</span>
          </button>

          <a
            href={openSiteHref || previewTo}
            target="_blank"
            rel="noreferrer"
            className="page-design-wizard__ghost-btn page-design-wizard__keep-label"
            title={previewLabel || 'Άνοιγμα site'}
          >
            <span className="material-symbols-outlined text-[18px]">open_in_new</span>
            <span>Άνοιγμα site</span>
          </a>

          <button
            type="button"
            className={`page-design-wizard__tool-save${dirty ? ' is-dirty' : ''}${
              !dirty && !saving ? ' is-clean' : ''
            }`}
            disabled={saving || !onSave || (!dirty && !saving)}
            onClick={() => onSave?.()}
            title={dirty ? 'Αποθήκευση όλων των αλλαγών' : 'Δεν υπάρχουν μη αποθηκευμένες αλλαγές'}
          >
            <span className="material-symbols-outlined text-[18px]">
              {saving ? 'progress_activity' : dirty ? 'save' : 'check'}
            </span>
            {saving ? 'Αποθήκευση…' : dirty ? 'Αποθήκευση' : 'Αποθηκευμένα'}
          </button>
        </div>
      </header>

      {wantsSplitButNarrow && !narrowPreviewOpen ? (
        <div className="page-design-wizard__narrow-banner" role="status">
          <p>Η προεπισκόπηση ανοίγει από κάτω σε στενή οθόνη.</p>
          <button
            type="button"
            className="page-design-wizard__ghost-btn is-active"
            onClick={() => setNarrowPreviewOpen(true)}
          >
            <span className="material-symbols-outlined text-[18px]">visibility</span>
            Προεπισκόπηση
          </button>
        </div>
      ) : null}

      <div className={`page-design-wizard__layout${showPreview ? ' has-preview' : ''}`}>
        {showEditor ? (
          <section className="page-design-wizard__settings" aria-label="Ρυθμίσεις σελίδας">
            <div className="page-design-wizard__tabs" role="tablist" aria-label="Ενότητες σχεδιασμού">
              {navSections.map((s) => {
                const active = section === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`page-design-wizard__tab${active ? ' is-active' : ''}`}
                    onClick={() => onSelectSection(s.id)}
                  >
                    <span className="material-symbols-outlined text-[16px]">{s.icon}</span>
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="page-design-wizard__main">{children}</div>
          </section>
        ) : null}

        {showPreview ? (
          <PageDesignLivePreview
            previewSrc={iframeSrc}
            previewPathLabel={previewPathLabel}
            designPage={designPage}
            refreshToken={previewRefreshToken}
            viewport={viewport}
            onViewportChange={setViewport}
            expanded={effectiveLayout === 'preview'}
            narrowOverlay={wantsSplitButNarrow && narrowPreviewOpen}
            onCloseNarrow={
              wantsSplitButNarrow && narrowPreviewOpen
                ? () => setNarrowPreviewOpen(false)
                : undefined
            }
          />
        ) : null}
      </div>

      {showEditor && dirty ? (
        <div className="page-design-wizard__mobile-save" role="status">
          <span className="text-xs font-semibold text-slate-600">Μη αποθηκευμένες αλλαγές</span>
          <button
            type="button"
            className="page-design-wizard__tool-save is-dirty"
            disabled={saving || !onSave}
            onClick={() => onSave?.()}
          >
            <span className="material-symbols-outlined text-[18px]">
              {saving ? 'progress_activity' : 'save'}
            </span>
            {saving ? 'Αποθήκευση…' : 'Αποθήκευση'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
