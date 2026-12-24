/**
 * Excursions (`?tab=routes`) table layout.
 * The buses hub rail + admin sidebar leave a narrow canvas at 1280px, so the
 * table is fluid (`table-fixed`, no large min-width) and the actions column
 * stays fully visible with a reserved min-width.
 */

export const EXCURSIONS_ACTIONS_HEADER = 'Ενέργειες';

/** Reserved width for edit/delete icons and the full «Ενέργειες» label. */
export const EXCURSIONS_ACTIONS_COL_MIN_PX = 124;

export const excursionsTableCardClass =
  'bg-surface-container-lowest rounded-[32px] shadow-level-2 card-inner-border flex flex-col min-w-0 max-w-full overflow-hidden';

export const excursionsTableScrollClass =
  'flex-1 min-w-0 max-w-full overflow-x-auto overscroll-x-contain';

export const excursionsTableClass =
  'w-full min-w-[52rem] table-fixed border-separate border-spacing-0 divide-y divide-surface-container-high';

export const excursionsThClass =
  'px-3 py-3 bg-surface-container-lowest text-left text-xs font-medium text-on-surface-variant uppercase tracking-wide whitespace-normal leading-tight';

export const excursionsThCenterClass =
  'px-3 py-3 bg-surface-container-lowest text-center text-xs font-medium text-on-surface-variant uppercase tracking-wide whitespace-normal leading-tight';

export const excursionsThRightClass =
  'px-3 py-3 bg-surface-container-lowest text-right text-xs font-medium text-on-surface-variant uppercase tracking-wide whitespace-normal leading-tight';

export const excursionsThActionsClass =
  'sticky right-0 z-20 w-[7.75rem] min-w-[7.75rem] px-3 pr-5 py-3 bg-surface-container-lowest text-right text-xs font-medium text-on-surface-variant uppercase tracking-normal whitespace-nowrap overflow-visible border-l border-surface-container-high shadow-[-10px_0_10px_-10px_rgba(15,23,42,0.22)]';

export const excursionsTdClass = 'px-3 py-4 overflow-hidden';

export const excursionsTdNowrapClass = 'px-3 py-4 whitespace-nowrap';

export const excursionsTdActionsClass =
  'sticky right-0 z-10 w-[7.75rem] min-w-[7.75rem] px-3 pr-5 py-4 whitespace-nowrap text-right font-body-md text-on-surface bg-surface-container-lowest border-l border-surface-container-high shadow-[-10px_0_10px_-10px_rgba(15,23,42,0.22)]';

export const excursionsColgroup = [
  { key: 'market', className: 'w-[12%]' },
  { key: 'name', className: 'w-[24%]' },
  { key: 'departure', className: 'w-[14%]' },
  { key: 'driver', className: 'w-[13%]' },
  { key: 'vehicle', className: 'w-[12%]' },
  { key: 'seats', className: 'w-[6.5rem]' },
  { key: 'price', className: 'w-[5.75rem]' },
  { key: 'actions', className: 'w-[7.75rem]' },
];

/** Content-box width left for the table after admin chrome at a desktop viewport. */
export function excursionsTableCanvasPx(viewportPx, { sidebarPx, railPx, chromePx } = {}) {
  const vp = Number(viewportPx) || 0;
  const sidebar = sidebarPx ?? (vp >= 1280 ? 320 : 280);
  const rail = railPx ?? 360;
  const chrome = chromePx ?? 44;
  return Math.max(0, vp - sidebar - rail - chrome);
}

export function excursionsActionsColumnFits(canvasPx) {
  return Number(canvasPx) >= EXCURSIONS_ACTIONS_COL_MIN_PX;
}
