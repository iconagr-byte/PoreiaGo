/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import {
  normalizeEditorStatus,
  studioSaveActionsEnabled,
  studioSaveStatusLabel,
} from './pageStudioSave.js';

describe('pageStudioSave drawer chrome', () => {
  it('labels unsaved, saving, saved, and clean states in Greek', () => {
    expect(studioSaveStatusLabel({ dirty: true })).toBe('Μη αποθηκευμένες αλλαγές');
    expect(studioSaveStatusLabel({ saving: true, dirty: true })).toBe('Αποθήκευση…');
    expect(studioSaveStatusLabel({ savedRecently: true })).toBe('Αποθηκεύτηκε');
    expect(studioSaveStatusLabel({})).toBe('Αποθηκευμένο');
    expect(studioSaveStatusLabel({ saveError: 'Αποτυχία αποθήκευσης' })).toBe(
      'Αποτυχία αποθήκευσης',
    );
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
      }),
    ).toEqual({
      hasUnsavedChanges: true,
      saving: false,
      saveError: 'Αποτυχία αποθήκευσης',
      savedRecently: true,
    });
  });
});
