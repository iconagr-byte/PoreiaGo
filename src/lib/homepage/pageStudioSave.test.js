/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  normalizeEditorStatus,
  studioSaveActionsEnabled,
  studioSaveStatusLabel,
} from './pageStudioSave.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('pageStudioSave drawer chrome', () => {
  it('labels unsaved, saving, saved, reverted, and clean states in Greek', () => {
    expect(studioSaveStatusLabel({ dirty: true })).toBe('Μη αποθηκευμένες αλλαγές');
    expect(studioSaveStatusLabel({ saving: true, dirty: true })).toBe('Αποθήκευση…');
    expect(studioSaveStatusLabel({ savedRecently: true })).toBe('Αποθηκεύτηκε ✓');
    expect(studioSaveStatusLabel({ revertedRecently: true })).toBe('Οι αλλαγές ακυρώθηκαν');
    expect(studioSaveStatusLabel({})).toBe('Καμία αλλαγή');
    expect(studioSaveStatusLabel({ saveError: 'Αποτυχία αποθήκευσης' })).toBe(
      'Αποτυχία αποθήκευσης',
    );
  });

  it('never treats a recent cancel as a save', () => {
    expect(
      studioSaveStatusLabel({ revertedRecently: true, savedRecently: true }),
    ).toBe('Οι αλλαγές ακυρώθηκαν');
    expect(
      studioSaveStatusLabel({ dirty: true, revertedRecently: true }),
    ).toBe('Μη αποθηκευμένες αλλαγές');
    expect(
      studioSaveStatusLabel({ saving: true, revertedRecently: true }),
    ).toBe('Αποθήκευση…');
  });

  it('enables Save and Cancel only when there are unsaved changes and save is idle', () => {
    expect(studioSaveActionsEnabled({ dirty: true, saving: false })).toBe(true);
    expect(studioSaveActionsEnabled({ dirty: false, saving: false })).toBe(false);
    expect(studioSaveActionsEnabled({ dirty: true, saving: true })).toBe(false);
  });

  it('normalizes parent editor status payloads', () => {
    expect(
      normalizeEditorStatus({
        hasUnsavedChanges: 1,
        saving: 0,
        saveError: 'Αποτυχία αποθήκευσης',
        savedRecently: true,
        revertedRecently: 1,
      }),
    ).toEqual({
      hasUnsavedChanges: true,
      saving: false,
      saveError: 'Αποτυχία αποθήκευσης',
      savedRecently: true,
      revertedRecently: true,
    });
  });

  it('reverts the preview and Admin draft without posting a save', () => {
    const preview = read('../../components/storefront/preview/PreviewDesignMode.jsx');
    const revertFn = preview.slice(
      preview.indexOf('const requestRevert'),
      preview.indexOf('const value = useMemo'),
    );
    expect(revertFn).toContain('postPdwRevert()');
    expect(revertFn).not.toContain('postPdwSave');
    expect(preview).toContain('revertedRecently');
    expect(preview).toContain('studioSaveStatusLabel');

    const panel = read('../../components/admin/HomepageSettingsPanel.jsx');
    const revertUnsaved = panel.slice(
      panel.indexOf('const revertUnsaved = useCallback'),
      panel.indexOf('revertUnsavedRef.current = revertUnsaved'),
    );
    expect(revertUnsaved).toContain('setForm(saved)');
    expect(revertUnsaved).toContain('pushHomepagePreviewDraft(saved)');
    expect(revertUnsaved).toContain('setRevertedRecently(true)');
    expect(revertUnsaved).not.toContain('updateSiteAppearance');
    expect(revertUnsaved).not.toContain('postPdwSave');
    expect(panel).toContain('PDW_BRIDGE.REVERT');
    expect(panel).toContain('revertUnsavedRef.current?.()');
  });
});
