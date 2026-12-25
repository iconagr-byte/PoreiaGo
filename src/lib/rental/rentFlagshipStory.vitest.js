import { describe, expect, it } from 'vitest';
import {
  RENT_FLAGSHIP_BENTO_IDS,
  RENT_FLAGSHIP_DETAIL_IDS,
  RENT_FLAGSHIP_HIGHLIGHT_IDS,
  rentFlagshipBento,
  rentFlagshipDetails,
  rentFlagshipHighlights,
  rentFlagshipPickupCopy,
  rentFlagshipStats,
} from './rentFlagshipStory.js';

describe('rentFlagshipStory', () => {
  it('keeps six bilingual highlights with matching ids', () => {
    const el = rentFlagshipHighlights('el');
    const en = rentFlagshipHighlights('en');
    expect(el.map((x) => x.id)).toEqual(RENT_FLAGSHIP_HIGHLIGHT_IDS);
    expect(en.map((x) => x.id)).toEqual(RENT_FLAGSHIP_HIGHLIGHT_IDS);
    expect(el[0].title).toMatch(/παραλαβή/i);
    expect(en[0].title).toMatch(/pickup/i);
  });

  it('exposes four expandable detail cards in both languages', () => {
    expect(rentFlagshipDetails('el').map((x) => x.id)).toEqual(RENT_FLAGSHIP_DETAIL_IDS);
    expect(rentFlagshipDetails('en').map((x) => x.id)).toEqual(RENT_FLAGSHIP_DETAIL_IDS);
  });

  it('never invents a fleet metric when the live count is empty', () => {
    const empty = rentFlagshipStats({ fleetCount: 0, lang: 'el' });
    expect(empty.map((x) => x.id)).toEqual(['roadside', 'book', 'fees']);
    expect(empty.some((x) => x.id === 'fleet')).toBe(false);

    const live = rentFlagshipStats({ fleetCount: 12, lang: 'en' });
    expect(live.find((x) => x.id === 'fleet')?.value).toBe('12');
    expect(live.find((x) => x.id === 'fees')?.value).toBe('€0');
  });

  it('pulls real tenant pickup locations into the bento copy', () => {
    expect(
      rentFlagshipPickupCopy({
        pickupLocations: ['Αεροδρόμιο', 'Λιμάνι', 'Γραφείο'],
        lang: 'el',
      }),
    ).toBe('Αεροδρόμιο · Λιμάνι · Γραφείο');

    const boxes = rentFlagshipBento({
      pickupLocations: ['Airport', 'Port'],
      lang: 'en',
    });
    expect(boxes.map((x) => x.id)).toEqual(RENT_FLAGSHIP_BENTO_IDS);
    expect(boxes.find((x) => x.id === 'pickup')?.copy).toBe('Airport · Port');
  });
});
