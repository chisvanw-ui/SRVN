import { describe, expect, it } from 'vitest';
import { filterRatesByPorts, matchesPortQuery, normalizePortText } from '../portSearch';
import type { FreightRate } from '../types';

const SAMPLE_RATES: FreightRate[] = [
  {
    id: 'r-1',
    code: 'RT-1',
    mode: 'OCEAN_FCL',
    carrierId: 'car-cos',
    carrierName: 'COSCO',
    pol: 'VNHPH',
    pod: 'MYBTU',
    containerType: '20DC',
    transitDays: 13,
    frequency: 'Weekly',
    currency: 'USD',
    baseBuyRate: 520,
    surcharges: [],
    localCharges: [],
    validFrom: '2026-08-01',
    validTo: '2026-08-31',
    freeTimeDemDet: '14 days',
    notes: 'Original quote HPH - BINTULU',
  },
  {
    id: 'r-2',
    code: 'RT-2',
    mode: 'OCEAN_FCL',
    carrierId: 'car-ym',
    carrierName: 'Yang Ming',
    pol: 'VNSGN',
    pod: 'BDCGP',
    containerType: '40RF',
    transitDays: 15,
    frequency: 'Weekly',
    currency: 'USD',
    baseBuyRate: 2300,
    surcharges: [],
    localCharges: [],
    validFrom: '2026-03-01',
    validTo: '2026-03-31',
    freeTimeDemDet: '10 days',
    notes: 'Original quote HCM - CHITTAGONG',
  },
];

describe('portSearch domain helper', () => {
  it('normalizes Vietnamese accents cleanly', () => {
    expect(normalizePortText('Hải Phòng')).toBe('hai phong');
    expect(normalizePortText('Đà Nẵng')).toBe('da nang');
  });

  it('matches UN/LOCODE, Vietnamese names, and short abbreviations', () => {
    expect(matchesPortQuery('VNHPH', 'Hải Phòng')).toBe(true);
    expect(matchesPortQuery('VNHPH', 'HPH')).toBe(true);
    expect(matchesPortQuery('MYBTU', 'bintulu')).toBe(true);
    expect(matchesPortQuery('VNSGN', 'Cát Lái')).toBe(true);
    expect(matchesPortQuery('BDCGP', 'chittagong')).toBe(true);
    expect(matchesPortQuery('VNSGN', 'Onahama')).toBe(false);
  });

  it('filters rates directly when typing port names in quotation wizard', () => {
    const res1 = filterRatesByPorts(SAMPLE_RATES, 'Hải Phòng', 'Bintulu', 'OCEAN_FCL');
    expect(res1.map((r) => r.id)).toEqual(['r-1']);

    const res2 = filterRatesByPorts(SAMPLE_RATES, 'HCM', '', 'OCEAN_FCL');
    expect(res2.map((r) => r.id)).toEqual(['r-2']);

    const res3 = filterRatesByPorts(SAMPLE_RATES, '', 'Chittagong');
    expect(res3.map((r) => r.id)).toEqual(['r-2']);
  });
});
