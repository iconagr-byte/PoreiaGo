import { describe, expect, it } from 'vitest';
import {
  normalizeDriverChatThreads,
  normalizeDriverList,
} from './driverChatInboxLoad.js';

describe('driver chat inbox payload shapes', () => {
  it('reads threads from the admin API object', () => {
    expect(normalizeDriverChatThreads({ threads: [{ driver_id: 'd1' }] })).toEqual([
      { driver_id: 'd1' },
    ]);
  });

  it('accepts a bare thread array', () => {
    expect(normalizeDriverChatThreads([{ driver_id: 'd2' }])).toEqual([{ driver_id: 'd2' }]);
  });

  it('reads drivers from either a list or a wrapped payload', () => {
    expect(normalizeDriverList([{ id: 'a', status: 'active' }])).toHaveLength(1);
    expect(normalizeDriverList({ drivers: [{ id: 'b' }] })).toEqual([{ id: 'b' }]);
    expect(normalizeDriverList({ unexpected: true })).toEqual([]);
  });
});
