import { describe, expect, it } from 'vitest';
import { canonicalAdminTab, isFleetLiveMapTab } from './adminTabAliases.js';

describe('admin tab aliases', () => {
  it('maps live_map deep links onto fleet_live_map', () => {
    expect(canonicalAdminTab('live_map')).toBe('fleet_live_map');
    expect(canonicalAdminTab('live-map')).toBe('fleet_live_map');
    expect(canonicalAdminTab('live_tracking')).toBe('fleet_live_map');
    expect(isFleetLiveMapTab('live_map')).toBe(true);
    expect(isFleetLiveMapTab('fleet_live_map')).toBe(true);
  });

  it('leaves unrelated tabs unchanged', () => {
    expect(canonicalAdminTab('driver_chat')).toBe('driver_chat');
    expect(canonicalAdminTab('routes')).toBe('routes');
  });
});
