import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ShipmentOperationsModal } from '../../src/components/shipments/ShipmentOperationsModal';
import { applyShipmentOperations, isShipmentBookingConfirmed, type ShipmentOperations } from '../../src/domain/shipmentOperations';
import type { Shipment } from '../../src/domain/types';
import '../../src/index.css';

// Explicit browser-only fixtures; no Firebase, server API or provider calls, and not a production build entry.
const initial: Shipment = {
  id: 'operations-browser-fixture', jobNo: `SR-FIXTURE-${'q'.repeat(100)}`,
  bookingNo: '', mblOrMawb: '', hblOrHawb: '', vesselOrFlight: '', voyageNo: '', etd: '', eta: '',
  idempotencyKey: 'ISOLATED-OPERATIONS', customerId: 'fixture-customer', customerName: 'Isolated operations fixture',
  salesOwnerId: 'fixture-owner', salesOwnerName: 'Fixture Sales', opsOwnerName: 'Fixture Operations',
  mode: 'OCEAN_FCL', incoterm: 'FOB', carrierName: 'Fixture Carrier', pol: 'VNSGN', pod: 'SGSIN',
  status: 'BOOKING_REQUESTED', containers: [], teu: 0, chargeableWeightKg: 0, volumeCbm: 0, costLines: [],
  commissionRate: 0, profitApproved: false, createdAt: '2026-12-29',
  milestones: [{ id: 'carrier-confirmation', stage: 'CONFIRMED', label: 'Carrier confirmation', plannedDate: '', location: 'VNSGN', completed: false }],
};
const fixture = { delayMs: 40, submissions: [] as { values: ShipmentOperations; expected: ShipmentOperations }[],
  saved: [] as Shipment[], closed: 0, shipment: initial, sessionKey: '' };
(window as any).__operationsTest = fixture;

function OperationsHarness() {
  const [shipment, setShipment] = useState(initial);
  const [open, setOpen] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [lang, setLang] = useState<'vi' | 'en'>('vi');
  const sessionKey = `operations:${epoch}`;
  const current = useRef({ sessionKey, shipment }); current.current = { sessionKey, shipment };
  fixture.shipment = shipment; fixture.sessionKey = sessionKey;
  (window as any).__operationsHarness = {
    renewSession: () => setEpoch((value) => value + 1),
    changeShipment: () => setShipment((value) => ({ ...value, id: `${value.id}-next`, bookingNo: 'NEXT-SHIPMENT' })),
    remoteChange: () => setShipment((value) => ({ ...value, bookingNo: 'SERVER-BOOKING' })),
    useEnglish: () => setLang('en'),
  };
  const save = async (id: string, values: ShipmentOperations, expected: ShipmentOperations) => {
    const session = sessionKey;
    fixture.submissions.push({ values, expected });
    await new Promise((resolve) => setTimeout(resolve, fixture.delayMs));
    if (current.current.sessionKey !== session || current.current.shipment.id !== id) return;
    const updated = applyShipmentOperations(current.current.shipment, values, expected);
    fixture.saved.push(updated); setShipment(updated);
  };
  return <main className="min-h-screen bg-slate-100 p-4 text-slate-900 sm:p-8">
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-lg font-semibold">Shipment operations — isolated browser fixture</h1>
      <button type="button" className="rounded-xl bg-blue-600 px-4 py-2 text-sm text-white" data-testid="fixture-open-operations" onClick={() => setOpen(true)}>Open operational details</button>
      <p className="break-all text-xs" data-testid="fixture-saved-booking">{shipment.bookingNo || 'No confirmed booking'}</p>
      <p className="text-xs" data-testid="fixture-booking-status">{isShipmentBookingConfirmed(shipment) ? 'CONFIRMED' : 'DRAFT'}</p>
      <ShipmentOperationsModal key={`${sessionKey}:${open ? shipment.id : ''}`} shipment={open ? shipment : null} lang={lang} sessionKey={sessionKey} enabled onSave={save}
        onClose={() => { fixture.closed += 1; setOpen(false); }} />
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<OperationsHarness />);
