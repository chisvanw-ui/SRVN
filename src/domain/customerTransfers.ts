import type { CustomerTaxIdentity } from './customerIdentity.ts';

export type CustomerTransferType = 'TRANSFER' | 'SWAP';
export type CustomerTransferStatus =
  | 'WAITING_CONSENT' | 'PENDING_APPROVAL' | 'APPROVED'
  | 'REJECTED' | 'CANCELLED' | 'STALE';
export type CustomerTransferAction = 'ACCEPT' | 'REJECT' | 'CANCEL' | 'APPROVE';

/** Minimal exact-match result. No contact, activity, contract or financial data. */
export interface CustomerTaxMatch {
  customerId: string;
  code?: string;
  companyName?: string;
  taxCode: string;
  country: string;
  ownerId: string;
  ownerName: string;
  revision: number;
  canOpen: boolean;
  canRequest: boolean;
}

export interface CustomerTaxLookupResult {
  status: 'AVAILABLE' | 'DUPLICATE' | 'UNIDENTIFIED';
  identity: CustomerTaxIdentity | null;
  matches: CustomerTaxMatch[];
}

/** Immutable request summary; it never grants access to the original full customer. */
export interface CustomerTransferLegView {
  customerId: string;
  customerCode: string;
  companyName: string;
  taxCode: string;
  country: string;
  fromOwnerId: string;
  fromOwnerName: string;
  toOwnerId: string;
  toOwnerName: string;
  expectedRevision: number;
}

export interface CustomerTransferRequestView {
  id: string;
  type: CustomerTransferType;
  requesterId: string;
  participantIds: string[];
  consentIds: string[];
  legs: CustomerTransferLegView[];
  status: CustomerTransferStatus;
  revision: number;
  reason: string;
  decisionReason?: string;
  createdAt: string;
  updatedAt: string;
  allowedActions: CustomerTransferAction[];
}

export const CUSTOMER_TRANSFER_PENDING_STATUSES: readonly CustomerTransferStatus[] = ['WAITING_CONSENT', 'PENDING_APPROVAL'];

export function isCustomerTransferPending(status: CustomerTransferStatus): boolean {
  return CUSTOMER_TRANSFER_PENDING_STATUSES.includes(status);
}
