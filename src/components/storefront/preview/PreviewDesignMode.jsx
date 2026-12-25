import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  isStorefrontPreviewMode,
  pushHomepagePreviewDraft,
  readHomepagePreviewDraft,
  subscribeHomepagePreviewDraft,
} from '../../../lib/homepage/homepagePreview.js';
import {
  PDW_BRIDGE,
  postPdwBridge,
  postPdwRequestEditorStatus,
  postPdwRevert,
  postPdwSave,
  scrollPreviewToSection,
  subscribePdwBridge,
} from '../../../lib/homepage/pageDesignBridge.js';
import {
  normalizeEditorStatus,
  studioSaveActionsEnabled,
  studioSaveStatusLabel,
} from '../../../lib/homepage/pageStudioSave.js';
import PageDesignBuilderPanel from '../../admin/homepage/PageDesignBuilderPanel.jsx';
import '../../../styles/page-design-wizard.css';
import '../../../styles/storefront-preview-builder.css';

const PreviewDesignCtx = createContext(null);

const SECTION_LABELS = {
  general: 'Γενικά',
  header: 'Header',
  hero: 'Hero',
  slider: 'Slider',
  trips: 'Καρτέλες',
  branding: 'Μάρκα',
  footer: 'Footer',
  copy: 'Υπηρεσίες /rent',
  'rent-hero': 'Hero',
  'rent-brand': 'Header',
  'rent-fleet': 'Στόλος',
  'rent-newsletter': 'Newsletter',
};

/** Nav sections that should outline the hero block when focused. */
const HERO_FOCUS_ALIASES = new Set(['slider', 'themes', 'general']);
/** Nav sections that should outline the header / brand when focused. */
const HEADER_FOCUS_ALIASES = new Set(['branding']);

export function usePreviewDesignMode() {
  return useContext(PreviewDesignCtx);
}

/**
 * Enables Divi-like section overlays only when `?preview=1`.
 * Outside preview mode this is a no-op passthrough.
 */
export function PreviewDesignModeProvider({ children, appearance }) {
  const enabled = isStorefrontPreviewMode();
  const [form, setFormState] = useState(() => {
    const draft = readHomepagePreviewDraft();
    return draft || appearance || {};
  });
  const [focusedSection, setFocusedSection] = useState(null);
  /** `{ section, instance }` — instance distinguishes multiple Builders for the same section (fleet cards). */
  const [openBuilderState, setOpenBuilderState] = useState({
    section: null,
    instance: null,
    focusId: null,
    title: null,
    initialTab: null,
  });
  const openSection = openBuilderState.section;
  const openInstance = openBuilderState.instance;
  const openFocus = openBuilderState.focusId;
  const openTitle = openBuilderState.title;
  const openTab = openBuilderState.initialTab;
  const syncingFromParent = useRef(false);
  const formRef = useRef(form);
  const [editorStatus, setEditorStatus] = useState(null);
  const [savedBaseline, setSavedBaseline] = useState(null);
  const [revertedRecently, setRevertedRecently] = useState(false);
  const revertedRecentlyTimerRef = useRef(null);

  const clearRevertedRecently = useCallback(() => {
    if (revertedRecentlyTimerRef.current) {
      window.clearTimeout(revertedRecentlyTimerRef.current);
      revertedRecentlyTimerRef.current = null;
    }
    setRevertedRecently(false);
  }, []);

  const markRevertedRecently = useCallback(() => {
    setRevertedRecently(true);
    if (revertedRecentlyTimerRef.current) window.clearTimeout(revertedRecentlyTimerRef.current);
    revertedRecentlyTimerRef.current = window.setTimeout(() => {
      revertedRecentlyTimerRef.current = null;
      setRevertedRecently(false);
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (revertedRecentlyTimerRef.current) window.clearTimeout(revertedRecentlyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    formRef.current = form;
  }, [form]);

  useEffect(() => {
    if (!enabled) return undefined;
    return subscribeHomepagePreviewDraft((draft) => {
      if (!draft || typeof draft !== 'object') return;
      syncingFromParent.current = true;
      setFormState((prev) => {
        const next = { ...prev, ...draft };
        return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
      });
      queueMicrotask(() => {
        syncingFromParent.current = false;
      });
    });
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !appearance) return;
    setFormState((prev) => ({ ...prev, ...appearance }));
  }, [enabled, appearance]);

  useEffect(() => {
    if (!enabled) return undefined;
    return subscribePdwBridge((msg) => {
      if (msg.type === PDW_BRIDGE.SECTION_FOCUS && msg.section) {
        setFocusedSection(msg.section);
      }
      // Left-nav → live preview: smooth-scroll to the mapped storefront section.
      // Re-fires when the same nav item is clicked again (parent always posts SCROLL).
      if (msg.type === PDW_BRIDGE.SCROLL_TO_SECTION && msg.section) {
        // Instant scroll so the Builder drawer mounts on the section, not on the old offset.
        scrollPreviewToSection(msg.section, { behavior: 'auto', block: 'start' });
      }
      if (msg.type === PDW_BRIDGE.OPEN_BUILDER && msg.section) {
        setFocusedSection(msg.section);
        setOpenBuilderState({
          section: msg.section,
          instance: null,
          focusId: null,
          title: null,
          initialTab: null,
        });
        // The previous Builder unmount used to restore the old scroll offset.
        // Scroll again after that swap so Footer / Καρτέλες stay in view.
        const section = msg.section;
        requestAnimationFrame(() => {
          scrollPreviewToSection(section, { behavior: 'auto', block: 'start' });
        });
      }
      if (msg.type === PDW_BRIDGE.CLOSE_BUILDER) {
        setOpenBuilderState({
          section: null,
          instance: null,
          focusId: null,
          title: null,
          initialTab: null,
        });
      }
      if (msg.type === PDW_BRIDGE.EDITOR_STATUS) {
        const next = normalizeEditorStatus(msg);
        setEditorStatus(next);
        if (!next.hasUnsavedChanges && !next.saving) {
          const current = formRef.current || {};
          if (Object.keys(current).length) {
            setSavedBaseline(JSON.stringify(current));
          }
        }
      }
    });
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    postPdwRequestEditorStatus();
    return undefined;
  }, [enabled]);

  useEffect(() => {
    if (!enabled || savedBaseline != null) return;
    if (!appearance || typeof appearance !== 'object') return;
    if (!Object.keys(appearance).length) return;
    setSavedBaseline(JSON.stringify({ ...(formRef.current || {}), ...appearance }));
  }, [enabled, appearance, savedBaseline]);

  const setForm = useCallback((updater) => {
    setFormState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      if (JSON.stringify(next) === JSON.stringify(prev)) return prev;
      // Publish after this updater returns so Strict Mode double-invoke does not
      // race; TripsSection already re-renders from ctx.form in the same commit.
      if (!syncingFromParent.current) {
        queueMicrotask(() => {
          pushHomepagePreviewDraft(next);
          postPdwBridge({ type: PDW_BRIDGE.APPEARANCE_SYNC, appearance: next });
        });
      }
      return next;
    });
  }, []);

  const selectSection = useCallback((sectionId) => {
    if (!sectionId) return;
    setFocusedSection(sectionId);
    postPdwBridge({ type: PDW_BRIDGE.SELECT_SECTION, section: sectionId });
  }, []);

  const openBuilder = useCallback(
    (sectionId, instanceId = null, initialTab = null) => {
      if (!sectionId) return;
      // Highlight left-nav only — parent must not scrollPreviewToSection here
      // (Γενικά → hero was jumping the preview to the top on every Builder click).
      selectSection(sectionId);
      setOpenBuilderState((cur) => {
        if (cur.section === sectionId && cur.instance === instanceId) {
          return { section: null, instance: null, focusId: null, title: null, initialTab: null };
        }
        return {
          section: sectionId,
          instance: instanceId,
          focusId: null,
          title: null,
          initialTab,
        };
      });
    },
    [selectSection],
  );

  /** Open one block's studio and keep it open while the click target changes. */
  const openBlock = useCallback((spec) => {
    const sectionId = spec?.sectionId;
    if (!sectionId) return;
    setFocusedSection(sectionId);
    setOpenBuilderState({
      section: sectionId,
      instance: spec.instanceId ?? null,
      focusId: spec.focusId ?? null,
      title: spec.title ?? null,
      initialTab: spec.initialTab ?? null,
    });
  }, []);

  const closeBuilder = useCallback(() => {
    setOpenBuilderState({
      section: null,
      instance: null,
      focusId: null,
      title: null,
      initialTab: null,
    });
  }, []);

  const requestThemes = useCallback(() => {
    postPdwBridge({ type: PDW_BRIDGE.REQUEST_THEMES });
    closeBuilder();
  }, [closeBuilder]);

  const localDirty =
    savedBaseline != null && JSON.stringify(form) !== savedBaseline;
  const dirty = Boolean(editorStatus?.hasUnsavedChanges) || localDirty;
  const saving = Boolean(editorStatus?.saving);
  const saveError = editorStatus?.saveError || '';
  const savedRecently = Boolean(editorStatus?.savedRecently) && !dirty && !saving;
  const showRevertedRecently =
    (revertedRecently || Boolean(editorStatus?.revertedRecently)) && !dirty && !saving;

  const wasDirtyRef = useRef(dirty);
  useEffect(() => {
    // A new edit after cancel must drop the revert banner immediately.
    if (!wasDirtyRef.current && dirty) clearRevertedRecently();
    wasDirtyRef.current = dirty;
  }, [dirty, clearRevertedRecently]);

  useEffect(() => {
    if (saving || savedRecently) clearRevertedRecently();
  }, [saving, savedRecently, clearRevertedRecently]);

  const requestSave = useCallback(() => {
    if (saving) return;
    clearRevertedRecently();
    postPdwSave();
  }, [saving, clearRevertedRecently]);

  const requestRevert = useCallback(() => {
    if (saving) return;
    // Restore the iframe immediately, then ask Admin to drop the draft.
    // This path must never post SAVE or persist to the backend.
    if (savedBaseline) {
      try {
        const saved = JSON.parse(savedBaseline);
        if (saved && typeof saved === 'object') {
          syncingFromParent.current = true;
          setForm(() => saved);
          pushHomepagePreviewDraft(saved);
          setSavedBaseline(JSON.stringify(saved));
          queueMicrotask(() => {
            syncingFromParent.current = false;
          });
        }
      } catch {
        /* parent revert still runs */
      }
    }
    markRevertedRecently();
    postPdwRevert();
  }, [saving, savedBaseline, setForm, markRevertedRecently]);

  const value = useMemo(() => {
    if (!enabled) return null;
    return {
      enabled: true,
      form,
      setForm,
      focusedSection,
      openSection,
      openInstance,
      openFocus,
      openBuilder,
      openBlock,
      closeBuilder,
      selectSection,
      requestThemes,
      dirty,
      saving,
      saveError,
      savedRecently,
      revertedRecently: showRevertedRecently,
      requestSave,
      requestRevert,
      sectionLabel: (id) => SECTION_LABELS[id] || id,
      isBuilderOpen: (sectionId, instanceId = null) =>
        openSection === sectionId && openInstance === instanceId,
    };
  }, [
    enabled,
    form,
    setForm,
    focusedSection,
    openSection,
    openInstance,
    openFocus,
    openBuilder,
    openBlock,
    closeBuilder,
    selectSection,
    requestThemes,
    dirty,
    saving,
    saveError,
    savedRecently,
    showRevertedRecently,
    requestSave,
    requestRevert,
  ]);

  if (!enabled) return children;

  return (
    <PreviewDesignCtx.Provider value={value}>
      {children}
      {openSection ? (
        <PreviewBuilderStudio
          key={`${openSection}:${openInstance || ''}:${openFocus || ''}:${openTab || ''}`}
          sectionId={openSection}
          title={openTitle || (value?.sectionLabel ? value.sectionLabel(openSection) : openSection)}
          focusId={openFocus}
          form={form}
          setForm={setForm}
          onClose={closeBuilder}
          onSelectThemes={requestThemes}
          initialTab={openTab}
          dirty={dirty}
          saving={saving}
          saveError={saveError}
          savedRecently={savedRecently}
          revertedRecently={showRevertedRecently}
          onSave={requestSave}
          onRevert={requestRevert}
        />
      ) : null}
    </PreviewDesignCtx.Provider>
  );
}

/**
 * Compact Builder control — place inline (e.g. right of ΠΡΟΓΡΑΜΜΑ ΕΚΔΡΟΜΩΝ)
 * or as a floating bar on a section overlay. Opens a fixed studio drawer
 * (not an absolute dropdown) so the preview never jumps.
 */
export function PreviewBuilderControl({
  sectionId,
  label,
  variant = 'inline',
  className = '',
  /** Unique key when several controls share the same sectionId (one drawer at a time). */
  instanceId = null,
  /** Button caption. Defaults to section title in dock, else «Επεξεργασία». */
  buttonLabel,
  /** Optional Builder tab to open (e.g. hero → «copy» for search label). */
  studioTab = null,
}) {
  const ctx = usePreviewDesignMode();
  const wrapRef = useRef(null);
  if (!ctx?.enabled || !sectionId) return null;

  const isOpen = ctx.isBuilderOpen
    ? ctx.isBuilderOpen(sectionId, instanceId)
    : ctx.openSection === sectionId && ctx.openInstance === instanceId;
  const title = label || ctx.sectionLabel(sectionId);
  const chipLabel =
    buttonLabel ||
    (variant === 'dock' ? title : 'Επεξεργασία');

  return (
    <div
      ref={wrapRef}
      className={`sf-preview-builder ${variant === 'bar' ? 'is-bar' : ''} ${
        variant === 'inline' || variant === 'dock' ? 'is-inline' : ''
      } ${variant === 'card' ? 'is-card' : ''} ${variant === 'dock' ? 'is-dock' : ''} ${
        isOpen ? 'is-open' : ''
      } ${className}`.trim()}
      data-pdw-section={sectionId}
      data-pdw-instance={instanceId || undefined}
    >
      <button
        type="button"
        className={`sf-preview-builder__btn${isOpen ? ' is-open' : ''}`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title={`Studio · ${title}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const y = typeof window !== 'undefined' ? window.scrollY : 0;
          ctx.openBuilder(sectionId, instanceId, studioTab);
          // Opening the portal must not change scroll position.
          if (typeof window !== 'undefined') {
            requestAnimationFrame(() => {
              window.scrollTo(0, y);
            });
          }
        }}
      >
        <span className="material-symbols-outlined sf-preview-builder__icon" aria-hidden>
          {isOpen ? 'close' : 'edit_square'}
        </span>
        <span className="sf-preview-builder__label">{isOpen ? 'Κλείσιμο' : chipLabel}</span>
      </button>
    </div>
  );
}

/**
 * Optional per-card Builder chip (hover-reveal). Prefer section-level
 * PreviewBuilderControl for shared card templates (trips / fleet / rent).
 * Renders nothing outside ?preview=1.
 */
export function PreviewCardBuilder({
  sectionId,
  label,
  instanceId,
  className = '',
}) {
  const ctx = usePreviewDesignMode();
  if (!ctx?.enabled || !sectionId || !instanceId) return null;
  return (
    <div className={`sf-preview-card-builder ${className}`.trim()}>
      <PreviewBuilderControl
        sectionId={sectionId}
        label={label}
        variant="card"
        instanceId={instanceId}
      />
    </div>
  );
}

/**
 * Fixed right-side studio drawer (portal). Replaces the old absolute dropdown
 * that jumped with the section and felt unreliable on long pages.
 */
function PreviewBuilderStudio({
  sectionId,
  title,
  focusId = null,
  form,
  setForm,
  onClose,
  onSelectThemes,
  initialTab = null,
  dirty = false,
  saving = false,
  saveError = '',
  savedRecently = false,
  revertedRecently = false,
  onSave,
  onRevert,
}) {
  const panelRef = useRef(null);
  const closeBtnRef = useRef(null);
  const peekBtnRef = useRef(null);
  const [peeking, setPeeking] = useState(false);
  const actionsEnabled = studioSaveActionsEnabled({ dirty, saving });
  const statusLabel = studioSaveStatusLabel({
    dirty,
    saving,
    savedRecently,
    revertedRecently,
    saveError,
  });

  useEffect(() => {
    if (peeking) peekBtnRef.current?.focus?.({ preventScroll: true });
    else closeBtnRef.current?.focus?.({ preventScroll: true });

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (peeking) {
          setPeeking(false);
          return;
        }
        onClose();
      }
    };
    const onDoc = (e) => {
      if (peeking) return;
      const t = e.target;
      if (panelRef.current?.contains(t)) return;
      if (t?.closest?.('.sf-preview-builder, [data-pdw-block], .sf-studio')) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDoc);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDoc);
    };
  }, [onClose, peeking]);

  if (typeof document === 'undefined') return null;

  const saveActions = (
    <>
      <button
        type="button"
        className="sf-studio__btn sf-studio__btn--ghost"
        disabled={!actionsEnabled}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onRevert?.();
        }}
      >
        Ακύρωση
      </button>
      <button
        type="button"
        className="sf-studio__btn sf-studio__btn--save"
        disabled={!actionsEnabled}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onSave?.();
        }}
      >
        {saving ? 'Αποθήκευση…' : 'Αποθήκευση'}
      </button>
    </>
  );

  return createPortal(
    <div className={`sf-studio pstudio-drawer${peeking ? ' is-peek' : ''}`} role="presentation">
      {peeking ? null : (
        <button
          type="button"
          className="sf-studio__backdrop"
          aria-label="Κλείσιμο studio"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }}
        />
      )}
      {peeking ? (
        <div
          ref={panelRef}
          className="sf-studio__peek"
          role="dialog"
          aria-label="Page Studio · προεπισκόπηση"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            ref={peekBtnRef}
            type="button"
            className="sf-studio__peek-open"
            onClick={(e) => {
              e.preventDefault();
              setPeeking(false);
            }}
          >
            <span className="material-symbols-outlined" aria-hidden>
              tune
            </span>
            Page Studio
          </button>
          {dirty || saving ? (
            <div className="sf-studio__peek-actions">
              {saveActions}
            </div>
          ) : null}
        </div>
      ) : (
        <aside
          ref={panelRef}
          className="sf-studio__panel"
          role="dialog"
          aria-modal="true"
          aria-label={`Studio · ${title}`}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <header className="sf-studio__chrome">
            <div className="sf-studio__chrome-copy min-w-0">
              <p className="sf-studio__eyebrow">Page Studio</p>
              <h2 className="sf-studio__heading truncate">{title}</h2>
            </div>
            <button
              type="button"
              className="sf-studio__peek-toggle"
              aria-label="Προεπισκόπηση"
              title="Προεπισκόπηση"
              onClick={(e) => {
                e.preventDefault();
                setPeeking(true);
              }}
            >
              <span className="material-symbols-outlined" aria-hidden>
                visibility
              </span>
              <span className="sf-studio__peek-toggle-label">Προεπισκόπηση</span>
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              className="sf-studio__close"
              aria-label="Κλείσιμο"
              onClick={(e) => {
                e.preventDefault();
                onClose();
              }}
            >
              <span className="material-symbols-outlined" aria-hidden>
                close
              </span>
            </button>
          </header>
          <div className="sf-studio__scroll">
            <PageDesignBuilderPanel
              section={sectionId}
              focusId={focusId}
              form={form}
              setForm={setForm}
              onSelectThemes={onSelectThemes}
              onClose={onClose}
              studio
              initialTab={initialTab}
            />
          </div>
          <footer className="sf-studio__footer">
            <p
              className={`sf-studio__status${dirty ? ' is-dirty' : ''}${
                saving ? ' is-saving' : ''
              }${saveError ? ' is-error' : ''}${savedRecently ? ' is-saved' : ''}${
                revertedRecently ? ' is-reverted' : ''
              }`}
              role="status"
            >
              {statusLabel}
            </p>
            <div className="sf-studio__footer-actions">{saveActions}</div>
          </footer>
        </aside>
      )}
    </div>,
    document.body,
  );
}

/**
 * Divi-like section wrapper: hover/selected outline + optional floating Builder bar.
 * Use `inlineControl` when the Builder sits inside the module header instead.
 */
export function PreviewEditableSection({
  sectionId,
  label,
  children,
  className = '',
  /** Hide the floating top-right bar (caller renders PreviewBuilderControl inline). */
  hideFloatingBar = false,
  as: Tag = 'div',
}) {
  const ctx = usePreviewDesignMode();
  if (!ctx?.enabled) {
    return Tag === 'div' && !className ? (
      children
    ) : (
      <Tag className={className || undefined}>{children}</Tag>
    );
  }

  // Slider / themes / general map onto the hero canvas for outline + scroll.
  const focused =
    ctx.focusedSection === sectionId ||
    (sectionId === 'hero' && HERO_FOCUS_ALIASES.has(ctx.focusedSection)) ||
    (sectionId === 'header' && HEADER_FOCUS_ALIASES.has(ctx.focusedSection));
  const open =
    ctx.openSection === sectionId ||
    (sectionId === 'hero' && ctx.openSection === 'slider');
  const title = label || ctx.sectionLabel(sectionId);
  // Stable anchors for left-nav preview scroll (also keep data-pdw-editable).
  const anchorId =
    sectionId === 'hero' || sectionId === 'footer' || sectionId === 'trips'
      ? sectionId
      : `pdw-${sectionId}`;

  return (
    <Tag
      id={anchorId}
      className={`sf-preview-section pdw-click-block ${className}`.trim()}
      data-pdw-editable={sectionId}
      data-pdw-block="1"
      data-pdw-focused={focused || open ? '1' : undefined}
      onMouseEnter={() => {
        /* outline via CSS :hover; keep focus sync soft */
      }}
      onClick={(e) => {
        if (!ctx.openBlock) return;
        if (e.target.closest?.('.sf-preview-builder, .sf-studio')) return;
        const nested = e.target.closest?.('[data-pdw-block]');
        if (nested && nested !== e.currentTarget) return;
        const interactive = e.target.closest?.(
          'a, button, input, select, textarea, label, [role="dialog"]',
        );
        // Footer links are the block. Search and nav controls stay usable.
        if (interactive && sectionId !== 'footer') return;
        if (interactive) e.preventDefault();
        e.stopPropagation();
        ctx.openBlock({
          sectionId,
          instanceId: sectionId,
          title,
        });
      }}
    >
      {!hideFloatingBar ? (
        <div className="sf-preview-section__bar" aria-hidden={false}>
          <span className="sf-preview-section__bar-label">{title}</span>
          <PreviewBuilderControl
            sectionId={sectionId}
            label={title}
            variant="bar"
            instanceId={`section-bar-${sectionId}`}
          />
        </div>
      ) : null}
      {children}
    </Tag>
  );
}
