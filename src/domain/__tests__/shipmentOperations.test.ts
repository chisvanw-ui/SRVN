import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '../seedData';
import { applyShipmentOperations, isShipmentBookingConfirmed, isShipmentBookingPrintConfirmed, readShipmentOperations, validateShipmentOperations } from '../shipmentOperations';

const shipment = createInitialSeedState().shipments[0];
const details = { bookingNo: 'REAL-BKG', mblOrMawb: '', hblOrHawb: '', vesselOrFlight: 'Actual vessel', voyageNo: '123W', etd: '2027-01-03', eta: '2027-01-20' };

describe('Shipment operational details', () => {
  it('keeps unknown fields empty and normalizes only explicitly entered strings', () => {
    expect(validateShipmentOperations(readShipmentOperations())).toEqual({ bookingNo: '', mblOrMawb: '', hblOrHawb: '', vesselOrFlight: '', voyageNo: '', etd: '', eta: '' });
    expect(validateShipmentOperations({ ...details, bookingNo: '  REAL-BKG  ' }).bookingNo).toBe('REAL-BKG');
  });
  it('validates real calendar dates, date order, lengths and control characters', () => {
    expect(() => validateShipmentOperations({ ...details, etd: '2027-02-29' })).toThrow('INVALID_DATE');
    expect(() => validateShipmentOperations({ ...details, eta: '2026-12-31' })).toThrow('INVALID_DATE_ORDER');
    expect(() => validateShipmentOperations({ ...details, bookingNo: 'x'.repeat(65) })).toThrow('INVALID_FIELD');
    expect(() => validateShipmentOperations({ ...details, voyageNo: '123\nW' })).toThrow('INVALID_FIELD');
    expect(validateShipmentOperations({ ...details, etd: '2028-02-29', eta: '' }).etd).toBe('2028-02-29');
  });
  it('updates planned ETD/ETA milestones without changing actual dates, ownership, costs or approval', () => {
    const actual = { ...shipment, profitApproved: true, overheadUsd: 120, atd: '2026-12-26', ata: '2026-12-30',
      milestones: [{ id: 'departure', stage: 'DEPARTED' as const, label: '', location: '', plannedDate: '', actualDate: '2026-12-26', completed: true },
        { id: 'arrival', stage: 'ARRIVED' as const, label: '', location: '', plannedDate: '', actualDate: '2026-12-30', completed: true }] };
    const updated = applyShipmentOperations(actual, { ...details, salesOwnerId: 'injected', costLines: [] } as typeof details, readShipmentOperations(actual));
    expect(updated.milestones.map((milestone) => milestone.plannedDate)).toEqual([details.etd, details.eta]);
    expect(updated.milestones.map((milestone) => milestone.actualDate)).toEqual(['2026-12-26', '2026-12-30']);
    expect(updated).toMatchObject({ salesOwnerId: actual.salesOwnerId, overheadUsd: 120, profitApproved: true, atd: actual.atd, ata: actual.ata });
    expect(updated.costLines).toBe(actual.costLines);
  });
  it('rejects an overwritten operational baseline while preserving unrelated newer financial changes', () => {
    const expected = readShipmentOperations(shipment);
    expect(() => applyShipmentOperations({ ...shipment, bookingNo: 'ANOTHER-EDIT' }, details, expected)).toThrow('SHIPMENT_CHANGED');
    const updated = applyShipmentOperations({ ...shipment, overheadUsd: 250 }, details, expected);
    expect(updated.overheadUsd).toBe(250);
  });
  it('prints draft until the carrier milestone and essential booking details are confirmed', () => {
    const ready = { ...shipment, ...details, status: 'CONFIRMED' as const };
    expect(isShipmentBookingConfirmed(ready)).toBe(true);
    expect(isShipmentBookingConfirmed({ ...ready, status: 'BOOKING_REQUESTED' })).toBe(false);
    expect(isShipmentBookingConfirmed({ ...ready, bookingNo: '' })).toBe(false);
    expect(isShipmentBookingConfirmed({ ...ready, vesselOrFlight: '' })).toBe(false);
    expect(isShipmentBookingConfirmed({ ...ready, eta: '' })).toBe(false);
    expect(isShipmentBookingConfirmed({ ...ready, eta: '2027-01-01' })).toBe(false);
    // B/L references can legitimately follow the carrier's confirmed booking.
    expect(isShipmentBookingConfirmed({ ...ready, mblOrMawb: '', hblOrHawb: '' })).toBe(true);
  });
  it('requires an active session and an acknowledged print snapshot without depending on map order or financial edits', () => {
    const ready = { ...shipment, ...details, status: 'CONFIRMED' as const };
    const reordered = Object.fromEntries(Object.entries(ready).reverse()) as typeof ready;
    expect(isShipmentBookingPrintConfirmed(ready, null, true)).toBe(false);
    expect(isShipmentBookingPrintConfirmed(ready, { ...reordered, bookingNo: 'PREVIOUS-BOOKING' }, true)).toBe(false);
    expect(isShipmentBookingPrintConfirmed(ready, reordered, true)).toBe(true);
    expect(isShipmentBookingPrintConfirmed({ ...ready, overheadUsd: 999, costLines: [] }, reordered, true)).toBe(true);
    expect(isShipmentBookingPrintConfirmed(ready, reordered, false)).toBe(false);
    expect(isShipmentBookingPrintConfirmed(ready, { ...reordered, milestones: [...ready.milestones, { id: 'pending-confirmation', stage: 'CONFIRMED', label: '', plannedDate: '', location: '', completed: false }] }, true)).toBe(false);
  });
});
