import type { Shipment } from './types';

export const SHIPMENT_OPERATION_LIMITS = {
  bookingNo: 64, mblOrMawb: 64, hblOrHawb: 64, vesselOrFlight: 160, voyageNo: 64, etd: 10, eta: 10,
} as const;
export type ShipmentOperations = Pick<Shipment, keyof typeof SHIPMENT_OPERATION_LIMITS>;
export type ShipmentOperationsErrorCode = 'INVALID_FIELD' | 'INVALID_DATE' | 'INVALID_DATE_ORDER' | 'SHIPMENT_CHANGED' | 'FORBIDDEN' | 'CLOUD_NOT_READY';

export class ShipmentOperationsError extends Error {
  readonly code: ShipmentOperationsErrorCode;
  constructor(code: ShipmentOperationsErrorCode) { super(code); this.name = 'ShipmentOperationsError'; this.code = code; }
}

export function readShipmentOperations(shipment?: Partial<Shipment> | null): ShipmentOperations {
  return Object.fromEntries(Object.keys(SHIPMENT_OPERATION_LIMITS).map((field) => {
    const value = shipment?.[field as keyof ShipmentOperations];
    return [field, typeof value === 'string' ? value : ''];
  })) as ShipmentOperations;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateShipmentOperations(input: ShipmentOperations): ShipmentOperations {
  const values = readShipmentOperations();
  for (const field of Object.keys(SHIPMENT_OPERATION_LIMITS) as (keyof ShipmentOperations)[]) {
    const value = input[field];
    if (typeof value !== 'string' || value.length > SHIPMENT_OPERATION_LIMITS[field] || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new ShipmentOperationsError('INVALID_FIELD');
    }
    values[field] = value.trim();
  }
  if ([values.etd, values.eta].some((value) => value && !validDate(value))) throw new ShipmentOperationsError('INVALID_DATE');
  if (values.etd && values.eta && values.eta < values.etd) throw new ShipmentOperationsError('INVALID_DATE_ORDER');
  return values;
}

export function sameShipmentOperations(a: ShipmentOperations, b: ShipmentOperations): boolean {
  return (Object.keys(SHIPMENT_OPERATION_LIMITS) as (keyof ShipmentOperations)[]).every((field) => a[field] === b[field]);
}

/** Only operational fields and their planned milestones change; actuals, owners and financial approvals stay intact. */
export function applyShipmentOperations(shipment: Shipment, input: ShipmentOperations, expected: ShipmentOperations): Shipment {
  if (!sameShipmentOperations(readShipmentOperations(shipment), expected)) throw new ShipmentOperationsError('SHIPMENT_CHANGED');
  const values = validateShipmentOperations(input);
  return { ...shipment, ...values, milestones: shipment.milestones.map((milestone) => {
    if (milestone.stage === 'DEPARTED' && values.etd !== shipment.etd) return { ...milestone, plannedDate: values.etd };
    if (milestone.stage === 'ARRIVED' && values.eta !== shipment.eta) return { ...milestone, plannedDate: values.eta };
    return milestone;
  }) };
}

/** Booking details can be printed before carrier confirmation, but must remain explicitly a draft. */
export function isShipmentBookingConfirmed(shipment: Shipment): boolean {
  if (!['CONFIRMED', 'GATE_IN', 'DEPARTED', 'IN_TRANSIT', 'ARRIVED', 'CUSTOMS_CLEARANCE', 'DELIVERED', 'CLOSED'].includes(shipment.status)) return false;
  if (shipment.milestones.some((milestone) => milestone.stage === 'CONFIRMED' && !milestone.completed)) return false;
  if (![shipment.bookingNo, shipment.carrierName, shipment.pol, shipment.pod].every((value) => Boolean(value?.trim()))) return false;
  if (['OCEAN_FCL', 'OCEAN_LCL'].includes(shipment.mode) && !shipment.vesselOrFlight.trim()) return false;
  try {
    const values = validateShipmentOperations(readShipmentOperations(shipment));
    return Boolean(values.etd && values.eta);
  } catch { return false; }
}

/** Compare the actual print fields, independently of Firestore map ordering or unrelated cost edits. */
export function isShipmentBookingPrintConfirmed(shipment: Shipment, confirmed: Shipment | null, sessionActive: boolean): boolean {
  if (!sessionActive || !confirmed || !isShipmentBookingConfirmed(shipment) || !isShipmentBookingConfirmed(confirmed)) return false;
  const snapshot = (value: Shipment) => ({
    ...readShipmentOperations(value),
    id: value.id, jobNo: value.jobNo, customerName: value.customerName, carrierName: value.carrierName,
    pol: value.pol, pod: value.pod, mode: value.mode, status: value.status,
    carrierConfirmation: value.milestones.filter((milestone) => milestone.stage === 'CONFIRMED')
      .map((milestone) => ({ completed: milestone.completed, actualDate: milestone.actualDate || '' })),
  });
  return JSON.stringify(snapshot(shipment)) === JSON.stringify(snapshot(confirmed));
}
