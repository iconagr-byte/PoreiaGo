/**
 * Page Studio drawer save/revert chrome — status copy and button enablement.
 * Parent Admin editor remains the source of truth; the iframe mirrors it.
 */

export function studioSaveStatusLabel({
  dirty = false,
  saving = false,
  savedRecently = false,
  revertedRecently = false,
  saveError = '',
} = {}) {
  if (saving) return 'Αποθήκευση…';
  if (saveError) return String(saveError);
  if (dirty) return 'Μη αποθηκευμένες αλλαγές';
  if (revertedRecently) return 'Οι αλλαγές ακυρώθηκαν';
  if (savedRecently) return 'Αποθηκεύτηκε ✓';
  return 'Καμία αλλαγή';
}

export function studioSaveActionsEnabled({ dirty = false, saving = false } = {}) {
  return Boolean(dirty) && !saving;
}

export function normalizeEditorStatus(msg = {}) {
  return {
    hasUnsavedChanges: Boolean(msg.hasUnsavedChanges),
    saving: Boolean(msg.saving),
    saveError: msg.saveError ? String(msg.saveError) : '',
    savedRecently: Boolean(msg.savedRecently),
    revertedRecently: Boolean(msg.revertedRecently),
  };
}
