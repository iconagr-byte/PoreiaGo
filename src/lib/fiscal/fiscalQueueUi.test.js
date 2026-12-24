import { describe, expect, it } from 'vitest';
import { fiscalPipelineBanner, fiscalQueueViewState } from './fiscalQueueUi.js';

describe('fiscal queue UI state', () => {
  it('shows an error instead of a healthy empty pipeline', () => {
    expect(
      fiscalQueueViewState({
        queue: [],
        error: 'operator does not exist: text = uuid',
        loading: false,
      }),
    ).toBe('error');
    expect(
      fiscalPipelineBanner({
        stats: { health: 'ok' },
        queueError: '503',
      }),
    ).toEqual({ health: 'degraded', label: 'Σφάλμα' });
  });

  it('keeps the success empty state only after a clean load', () => {
    expect(fiscalQueueViewState({ queue: [], error: '', loading: false })).toBe('empty');
    expect(fiscalPipelineBanner({ stats: { health: 'ok' }, queueError: '' })).toEqual({
      health: 'ok',
      label: 'Υγιές',
    });
  });
});
