import { describe, expect, it } from 'vitest';
import {
  compactPricingMessage,
  normalizePortCode,
  validateAndNormalizeLane,
} from '../portNormalizer.ts';

describe('portNormalizer', () => {
  it('normalizes Vietnamese and global port aliases accurately', () => {
    expect(normalizePortCode('Cát Lái (HCM)').code).toBe('VNSGN');
    expect(normalizePortCode('Hải Phòng').code).toBe('VNHPH');
    expect(normalizePortCode('HPH').code).toBe('VNHPH');
    expect(normalizePortCode('Cái Mép').code).toBe('VNCLI');
    expect(normalizePortCode('Chattogram').code).toBe('BDCGP');
    expect(normalizePortCode('Bintulu').code).toBe('MYBTU');
    expect(normalizePortCode('Hamburg (DEHAM)').code).toBe('DEHAM');
    expect(normalizePortCode('Rotterdam, NL').code).toBe('NLRTM');
    expect(normalizePortCode('Los Angeles, CA').code).toBe('USLAX');
    expect(normalizePortCode('Maputo').code).toBe('MZMPM');
  });

  it('flags unrecognized ports instead of faking defaults', () => {
    const res = normalizePortCode('Unknown Tiny Pier 99');
    expect(res.matched).toBe(false);
    expect(res.code).not.toBe('VNSGN');
    expect(res.code).not.toBe('USLAX');
  });

  it('auto-corrects swapped POL/POD when a single explicit POL:/POD: label pair exists', () => {
    const msg = 'POD: Hải Phòng\nPOL: Shanghai\n40HC $650';
    const result = validateAndNormalizeLane('VNHPH', 'CNSHA', msg, 'vi');
    expect(result.swappedApplied).toBe(true);
    expect(result.pol.code).toBe('CNSHA');
    expect(result.pod.code).toBe('VNHPH');
  });

  it('warns when POL equals POD', () => {
    const result = validateAndNormalizeLane('Cat Lai', 'VNSGN', '', 'vi');
    expect(result.pol.code).toBe('VNSGN');
    expect(result.pod.code).toBe('VNSGN');
    expect(result.warning).toContain('trùng nhau');
  });

  it('compacts long noisy messages without losing table rows', () => {
    const raw = 'Header   Info\n\n\n\n============\nHPH\tUSLAX\t$2,650\n------------\nHCM\tDEHAM\t$3,450\n\n';
    const out = compactPricingMessage(raw);
    expect(out).not.toContain('============');
    expect(out).not.toContain('------------');
    expect(out).toContain('HPH | USLAX | $2,650');
    expect(out).toContain('HCM | DEHAM | $3,450');
  });
});
