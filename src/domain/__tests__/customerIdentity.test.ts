import { describe, expect, it } from 'vitest';
import { CustomerIdentityError, normalizeCustomerCountry, normalizeCustomerTaxIdentity } from '../customerIdentity';
import { isCustomerTransferPending } from '../customerTransfers';

describe('customer tax identity matching', () => {
  it.each(['Vietnam', 'Việt Nam', 'VIỆT NAM', 'VN', 'vnm', ' Viet-Nam ', 'ＶＮ'])('resolves Vietnam alias %s', (country) => {
    expect(normalizeCustomerTaxIdentity('0312.345.678-001', country)).toEqual({
      countryCode: 'VN', normalizedTaxCode: '0312345678001', key: 'VN__0312345678001',
    });
  });

  it('normalizes Unicode width and formatting while preserving leading zeroes and branch digits', () => {
    expect(normalizeCustomerTaxIdentity(' ０３１２ ３４５ ６７８－００１ ', 'Việt Nam')?.key).toBe('VN__0312345678001');
    expect(normalizeCustomerTaxIdentity('0312345678', 'VN')?.key).not.toBe(normalizeCustomerTaxIdentity('0312345678-001', 'VN')?.key);
    expect(normalizeCustomerTaxIdentity('003123456789', 'VN')?.normalizedTaxCode).toBe('003123456789');
  });

  it('supports generic alphanumeric foreign IDs and isolates country namespaces', () => {
    expect(normalizeCustomerTaxIdentity('ab-00.12', ' sg ')).toEqual({ countryCode: 'SG', normalizedTaxCode: 'AB0012', key: 'SG__AB0012' });
    expect(normalizeCustomerTaxIdentity('AB0012', 'US')?.key).not.toBe(normalizeCustomerTaxIdentity('AB0012', 'SG')?.key);
    expect(normalizeCustomerTaxIdentity('123456789012', 'VN')?.normalizedTaxCode).toBe('123456789012');
  });

  it.each(['', ' ', '\t\n', '　'])('keeps a blank tax ID explicitly unidentified', (taxCode) => {
    expect(normalizeCustomerTaxIdentity(taxCode, '')).toBeNull();
  });

  it.each(['123', 'A'.repeat(33), '../0312345678', '03/12345678', '--.. ', 'AB_1234', 'AB\u200b1234'])('rejects unsafe or ambiguous identifiers %s', (taxCode) => {
    expect(() => normalizeCustomerTaxIdentity(taxCode, 'VN')).toThrow(CustomerIdentityError);
    try { normalizeCustomerTaxIdentity(taxCode, 'VN'); } catch (error) { expect((error as CustomerIdentityError).code).toBe('INVALID_TAX_CODE'); }
  });

  it.each(['', 'Singapore', 'United States', 'VNN', '../VN', 'U S'])('requires an explicit resolved country for %s', (country) => {
    expect(() => normalizeCustomerCountry(country)).toThrow(CustomerIdentityError);
    try { normalizeCustomerTaxIdentity('0312345678', country); } catch (error) { expect((error as CustomerIdentityError).code).toBe('INVALID_COUNTRY'); }
  });

  it('does not coerce numeric tax IDs and lose zeroes or accept non-text countries', () => {
    expect(() => normalizeCustomerTaxIdentity(312345678 as unknown as string, 'VN')).toThrow(CustomerIdentityError);
    expect(() => normalizeCustomerTaxIdentity('0312345678', null as unknown as string)).toThrow(CustomerIdentityError);
  });

  it('identifies only consent and approval waits as pending', () => {
    expect(isCustomerTransferPending('WAITING_CONSENT')).toBe(true);
    expect(isCustomerTransferPending('PENDING_APPROVAL')).toBe(true);
    for (const state of ['APPROVED', 'REJECTED', 'CANCELLED', 'STALE'] as const) expect(isCustomerTransferPending(state)).toBe(false);
  });
});
