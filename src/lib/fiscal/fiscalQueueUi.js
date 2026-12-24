/** Payments panel fiscal-queue view state — never treat a failed load as healthy. */

export function fiscalQueueViewState({ queue, error, loading } = {}) {
  if (loading) return 'loading';
  if (error) return 'error';
  if (!Array.isArray(queue) || queue.length === 0) return 'empty';
  return 'ready';
}

export function fiscalPipelineBanner({ stats, queueError } = {}) {
  if (queueError) {
    return {
      health: 'degraded',
      label: 'Σφάλμα',
    };
  }
  if (!stats) return null;
  if (stats.health === 'ok') return { health: 'ok', label: 'Υγιές' };
  if (stats.health === 'degraded') return { health: 'degraded', label: 'Αποτυχίες' };
  return { health: 'busy', label: 'Σε επεξεργασία' };
}
