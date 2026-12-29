import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Ship, Building2 } from 'lucide-react';
import type { ProspectCategory, QueueFilterId, QuickCreatePayload } from '../types/freight';
import { QUEUE_FILTERS } from '../data/mockFreightData';

interface QuickActionModalProps {
  open: boolean;
  onClose: () => void;
  defaultQueue: QueueFilterId | null;
  onSubmit: (payload: QuickCreatePayload) => Promise<void>;
}

export const QuickActionModal: React.FC<QuickActionModalProps> = ({
  open,
  onClose,
  defaultQueue,
  onSubmit,
}) => {
  const [kind, setKind] = useState<'booking' | 'prospect'>('booking');
  const [submitting, setSubmitting] = useState(false);

  // Booking fields
  const [bookingNo, setBookingNo] = useState('SRL-2612-099');
  const [carrier, setCarrier] = useState('Maersk');
  const [vessel, setVessel] = useState('MAERSK SENTOSA');
  const [commodity, setCommodity] = useState('Frozen Pangasius Fillets');
  const [pol, setPol] = useState('VNSGN');
  const [pod, setPod] = useState('MZMPM');
  const [etd, setEtd] = useState('2027-01-05');
  const [teu, setTeu] = useState(4);
  const [queue, setQueue] = useState<QueueFilterId>(defaultQueue ?? 'cross_trade_id_mz');

  // Prospect fields
  const [companyName, setCompanyName] = useState('');
  const [province, setProvince] = useState('Cần Thơ');
  const [category, setCategory] = useState<ProspectCategory>('seafood');
  const [estimatedTeuMonth, setEstimatedTeuMonth] = useState(20);
  const [primaryLane, setPrimaryLane] = useState('VNSGN → NLRTM');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (kind === 'prospect' && !companyName.trim()) return;
    setSubmitting(true);
    try {
      if (kind === 'booking') {
        await onSubmit({
          kind: 'booking',
          bookingNo,
          carrier,
          vessel,
          commodity,
          pol,
          pod,
          etd,
          teu: Number(teu) || 2,
          queue,
        });
      } else {
        await onSubmit({
          kind: 'prospect',
          companyName,
          province,
          category,
          estimatedTeuMonth: Number(estimatedTeuMonth) || 10,
          primaryLane,
          contactName,
          contactEmail,
        });
      }
      setCompanyName('');
      setContactName('');
      setContactEmail('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full h-9 px-3 rounded-[9px] border border-[#E5E7EB] dark:border-white/10 bg-[#F9FAFB] dark:bg-[#111315] text-[13px] text-[#111315] dark:text-white placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#C45D3E]/40 focus:border-[#C45D3E] transition-all';
  const labelClass = 'block text-[11px] font-medium text-[#6B7280] dark:text-zinc-400 mb-1';

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-[3px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-lg rounded-[18px] bg-white dark:bg-[#1A1D22] border border-[#E5E7EB] dark:border-white/10 shadow-[0_24px_70px_rgba(0,0,0,0.35)] overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[#E5E7EB] dark:border-white/[0.08] flex items-center justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white">
                  Quick Create
                </h2>
                <p className="text-[12px] text-[#6B7280] dark:text-zinc-400">
                  Add a new shipment booking or ĐBSCL exporter prospect
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] dark:text-zinc-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Kind Switcher */}
            <div className="px-5 pt-4">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-black/[0.04] dark:bg-white/[0.05]">
                <button
                  type="button"
                  onClick={() => setKind('booking')}
                  className={[
                    'h-8 rounded-[8px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 transition-all',
                    kind === 'booking'
                      ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315] shadow-sm'
                      : 'text-[#6B7280] dark:text-zinc-400',
                  ].join(' ')}
                >
                  <Ship className="w-3.5 h-3.5" />
                  Booking
                </button>
                <button
                  type="button"
                  onClick={() => setKind('prospect')}
                  className={[
                    'h-8 rounded-[8px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 transition-all',
                    kind === 'prospect'
                      ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315] shadow-sm'
                      : 'text-[#6B7280] dark:text-zinc-400',
                  ].join(' ')}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  ĐBSCL Prospect
                </button>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
              {kind === 'booking' ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Booking Reference</label>
                      <input
                        className={`${inputClass} tabular-nums`}
                        value={bookingNo}
                        onChange={(e) => setBookingNo(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Carrier</label>
                      <select
                        className={inputClass}
                        value={carrier}
                        onChange={(e) => setCarrier(e.target.value)}
                      >
                        <option>Maersk</option>
                        <option>MSC</option>
                        <option>CMA CGM</option>
                        <option>COSCO</option>
                        <option>Hapag-Lloyd</option>
                        <option>ONE</option>
                        <option>SITC</option>
                        <option>ZIM</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Vessel</label>
                      <input
                        className={inputClass}
                        value={vessel}
                        onChange={(e) => setVessel(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Queue</label>
                      <select
                        className={inputClass}
                        value={queue}
                        onChange={(e) => setQueue(e.target.value as QueueFilterId)}
                      >
                        {QUEUE_FILTERS.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className={labelClass}>Commodity</label>
                    <input
                      className={inputClass}
                      value={commodity}
                      onChange={(e) => setCommodity(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-2.5">
                    <div>
                      <label className={labelClass}>POL</label>
                      <input
                        className={`${inputClass} uppercase`}
                        value={pol}
                        onChange={(e) => setPol(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>POD</label>
                      <input
                        className={`${inputClass} uppercase`}
                        value={pod}
                        onChange={(e) => setPod(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>ETD</label>
                      <input
                        type="date"
                        className={`${inputClass} tabular-nums`}
                        value={etd}
                        onChange={(e) => setEtd(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>TEU</label>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        className={`${inputClass} tabular-nums`}
                        value={teu}
                        onChange={(e) => setTeu(Number(e.target.value))}
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className={labelClass}>Exporter Company Name *</label>
                    <input
                      className={inputClass}
                      placeholder="e.g., Vinh Long AquaPack Co., Ltd"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Province</label>
                      <input
                        className={inputClass}
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Sector</label>
                      <select
                        className={inputClass}
                        value={category}
                        onChange={(e) => setCategory(e.target.value as ProspectCategory)}
                      >
                        <option value="seafood">Seafood</option>
                        <option value="rice">Rice</option>
                        <option value="packaging">Packaging</option>
                        <option value="wood_craft">Wood & Craft</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Est. TEU / Month</label>
                      <input
                        type="number"
                        min={1}
                        className={`${inputClass} tabular-nums`}
                        value={estimatedTeuMonth}
                        onChange={(e) => setEstimatedTeuMonth(Number(e.target.value))}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Primary Lane</label>
                      <input
                        className={inputClass}
                        value={primaryLane}
                        onChange={(e) => setPrimaryLane(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Contact Person</label>
                      <input
                        className={inputClass}
                        placeholder="Export Manager"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Contact Email</label>
                      <input
                        type="email"
                        className={inputClass}
                        placeholder="export@company.vn"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-3.5 rounded-[9px] text-[12.5px] font-medium text-[#6B7280] dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 rounded-[9px] bg-[#C45D3E] hover:bg-[#B25033] text-white text-[12.5px] font-medium transition-colors disabled:opacity-60"
                >
                  {submitting
                    ? 'Saving...'
                    : kind === 'booking'
                    ? 'Create Booking'
                    : 'Add Prospect'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
