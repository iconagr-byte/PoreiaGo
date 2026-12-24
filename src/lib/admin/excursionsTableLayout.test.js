import { describe, expect, it } from 'vitest';
import {
  EXCURSIONS_ACTIONS_COL_MIN_PX,
  EXCURSIONS_ACTIONS_HEADER,
  excursionsActionsColumnFits,
  excursionsTableCanvasPx,
  excursionsTableClass,
  excursionsTableScrollClass,
  excursionsTdActionsClass,
  excursionsThActionsClass,
} from './excursionsTableLayout.js';

describe('excursions table actions column', () => {
  it('keeps the full Ενέργειες label and a reserved min width', () => {
    expect(EXCURSIONS_ACTIONS_HEADER).toBe('Ενέργειες');
    expect(excursionsThActionsClass).toContain('whitespace-nowrap');
    expect(excursionsThActionsClass).toContain('min-w-[7.75rem]');
    expect(excursionsThActionsClass).toContain('sticky');
    expect(excursionsThActionsClass).toContain('right-0');
    expect(excursionsThActionsClass).toContain('pr-5');
    expect(excursionsThActionsClass).not.toContain('truncate');
    expect(excursionsTdActionsClass).toContain('bg-surface-container-lowest');
    expect(excursionsTdActionsClass).toContain('min-w-[7.75rem]');
    expect(excursionsTdActionsClass).toContain('pr-5');
  });

  it('keeps a readable table width and a sticky actions fallback when the canvas is narrow', () => {
    expect(excursionsTableClass).toContain('table-fixed');
    expect(excursionsTableClass).toContain('w-full');
    expect(excursionsTableClass).toContain('border-separate');
    expect(excursionsTableClass).toContain('min-w-[52rem]');
    expect(excursionsTableScrollClass).toContain('overflow-x-auto');
    expect(excursionsTableScrollClass).toContain('min-w-0');
    expect(excursionsTdActionsClass).toContain('sticky');
    expect(excursionsTdActionsClass).toContain('right-0');
  });

  it('leaves enough canvas for the actions column at 1280px and 1920px', () => {
    const canvas1280 = excursionsTableCanvasPx(1280);
    const canvas1920 = excursionsTableCanvasPx(1920);
    expect(canvas1280).toBeGreaterThan(EXCURSIONS_ACTIONS_COL_MIN_PX);
    expect(canvas1920).toBeGreaterThan(EXCURSIONS_ACTIONS_COL_MIN_PX);
    expect(excursionsActionsColumnFits(canvas1280)).toBe(true);
    expect(excursionsActionsColumnFits(canvas1920)).toBe(true);
  });
});
