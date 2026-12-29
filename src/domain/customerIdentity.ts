/** Matching keys only. These helpers do not verify a tax registration or legal status. */
export interface CustomerTaxIdentity {
  countryCode: string;
  normalizedTaxCode: string;
  key: string;
}

export type CustomerIdentityErrorCode = 'INVALID_COUNTRY' | 'INVALID_TAX_CODE';

export class CustomerIdentityError extends Error {
  readonly code: CustomerIdentityErrorCode;

  constructor(code: CustomerIdentityErrorCode, message: string) {
    super(message);
    this.name = 'CustomerIdentityError';
    this.code = code;
  }
}

/** Resolve explicit Vietnam aliases; other countries must be an explicit two-letter code. */
export function normalizeCustomerCountry(country: string): string {
  if (typeof country !== 'string' || country.length > 80) {
    throw new CustomerIdentityError('INVALID_COUNTRY', 'Choose a two-letter country code for tax identity matching.');
  }
  const normalized = country.normalize('NFKC').trim().toUpperCase();
  const alias = normalized.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s.\-]+/g, '');
  if (['VIETNAM', 'VN', 'VNM'].includes(alias)) return 'VN';
  if (/^[A-Z]{2}$/.test(normalized)) return normalized;
  throw new CustomerIdentityError('INVALID_COUNTRY', 'Choose a two-letter country code; an unresolved country name needs review.');
}

/**
 * Empty tax IDs remain explicitly unidentified. Never replace them with sample data.
 * Leading zeroes and all branch digits are retained; punctuation used for formatting
 * is removed. Generic alphanumeric IDs support domestic and foreign customer records.
 */
export function normalizeCustomerTaxIdentity(taxCode: string, country: string): CustomerTaxIdentity | null {
  if (typeof taxCode !== 'string' || taxCode.length > 120) {
    throw new CustomerIdentityError('INVALID_TAX_CODE', 'Tax code must contain 4–32 letters or digits after formatting is removed.');
  }
  const trimmed = taxCode.normalize('NFKC').trim();
  if (!trimmed) return null;
  const normalizedTaxCode = trimmed.toUpperCase().replace(/[\s.\-]+/g, '');
  if (!/^[A-Z0-9]{4,32}$/.test(normalizedTaxCode)) {
    throw new CustomerIdentityError('INVALID_TAX_CODE', 'Tax code must contain 4–32 letters or digits after formatting is removed.');
  }
  const countryCode = normalizeCustomerCountry(country);
  return { countryCode, normalizedTaxCode, key: `${countryCode}__${normalizedTaxCode}` };
}
