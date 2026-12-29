import { INITIAL_FREIGHT_DATA } from '../data/mockFreightData';
import type {
  BlDocumentTask,
  CustomsClearanceItem,
  FreightSnapshot,
  OpsMessage,
  Prospect,
  QuickCreatePayload,
  Shipment,
} from '../types/freight';

/**
 * Toggle to true once Supabase client & tables are configured.
 * Table names match the commented queries below 1:1.
 */
const USE_SUPABASE = false;
const STORAGE_KEY = 'sorrel_freight_state_v1';

// import { createClient } from '@supabase/supabase-js';
// const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

function readLocalSnapshot(): FreightSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(INITIAL_FREIGHT_DATA);
    const parsed = JSON.parse(raw) as FreightSnapshot;
    if (Array.isArray(parsed.shipments) && Array.isArray(parsed.blDocumentTasks)) {
      return parsed;
    }
  } catch {
    // ignore corrupted local storage and restore seed snapshot
  }
  return structuredClone(INITIAL_FREIGHT_DATA);
}

function writeLocalSnapshot(snapshot: FreightSnapshot): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

export const freightRepository = {
  async loadSnapshot(): Promise<FreightSnapshot> {
    if (USE_SUPABASE) {
      // const [shipments, blDocumentTasks, customsItems, schedules, prospects, opsThreads, opsMessages] = await Promise.all([
      //   supabase.from('shipments').select('*').order('etd', { ascending: true }),
      //   supabase.from('bl_document_tasks').select('*').order('due_at', { ascending: true }),
      //   supabase.from('customs_items').select('*').order('updated_at', { ascending: false }),
      //   supabase.from('schedule_events').select('*').order('date', { ascending: true }),
      //   supabase.from('prospects').select('*').order('estimated_teu_month', { ascending: false }),
      //   supabase.from('ops_threads').select('*'),
      //   supabase.from('ops_messages').select('*').order('created_at', { ascending: true }),
      // ]);
      throw new Error('Supabase client is not wired yet. Keep USE_SUPABASE = false for mock mode.');
    }
    return readLocalSnapshot();
  },

  saveSnapshot(snapshot: FreightSnapshot): void {
    if (!USE_SUPABASE) {
      writeLocalSnapshot(snapshot);
    }
  },

  resetToSeed(): FreightSnapshot {
    const fresh = structuredClone(INITIAL_FREIGHT_DATA);
    writeLocalSnapshot(fresh);
    return fresh;
  },

  async toggleBlTask(taskId: string, nextCompleted: boolean): Promise<BlDocumentTask | null> {
    if (USE_SUPABASE) {
      // const { data, error } = await supabase
      //   .from('bl_document_tasks')
      //   .update({ completed: nextCompleted })
      //   .eq('id', taskId)
      //   .select()
      //   .single();
      // if (error) throw error;
      // return data;
    }
    const snap = readLocalSnapshot();
    const found = snap.blDocumentTasks.find((t) => t.id === taskId);
    if (!found) return null;
    found.completed = nextCompleted;
    writeLocalSnapshot(snap);
    return { ...found };
  },

  async updateCustomsStatus(
    itemId: string,
    status: CustomsClearanceItem['status']
  ): Promise<CustomsClearanceItem | null> {
    if (USE_SUPABASE) {
      // const { data, error } = await supabase
      //   .from('customs_items')
      //   .update({ status, updated_at: new Date().toISOString() })
      //   .eq('id', itemId)
      //   .select()
      //   .single();
      // if (error) throw error;
      // return data;
    }
    const snap = readLocalSnapshot();
    const found = snap.customsItems.find((c) => c.id === itemId);
    if (!found) return null;
    found.status = status;
    found.updatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    writeLocalSnapshot(snap);
    return { ...found };
  },

  async sendOpsMessage(message: Omit<OpsMessage, 'id' | 'timestamp'>): Promise<OpsMessage> {
    const created: OpsMessage = {
      ...message,
      id: `msg-${Date.now()}`,
      timestamp: new Date().toTimeString().slice(0, 5),
    };
    if (USE_SUPABASE) {
      // const { data, error } = await supabase
      //   .from('ops_messages')
      //   .insert(created)
      //   .select()
      //   .single();
      // if (error) throw error;
      // return data;
    }
    const snap = readLocalSnapshot();
    snap.opsMessages.push(created);
    writeLocalSnapshot(snap);
    return created;
  },

  async createQuickItem(payload: QuickCreatePayload): Promise<Shipment | Prospect> {
    if (payload.kind === 'booking') {
      const shipment: Shipment = {
        id: `shp-${Date.now()}`,
        bookingNo: payload.bookingNo.trim() || `SRL-2612-${String(Math.floor(100 + Math.random() * 899))}`,
        blNo: `PENDING-${String(Math.floor(1000 + Math.random() * 8999))}`,
        vessel: payload.vessel.trim() || 'TBC VESSEL',
        voyage: '001E',
        carrier: payload.carrier.trim() || 'Maersk',
        commodity: payload.commodity.trim() || 'General Cargo',
        tradeType: payload.queue === 'cross_trade_id_mz' ? 'CROSS_TRADE' : payload.queue === 'haiphong_feeder' ? 'FEEDER' : 'EXPORT',
        queues: [payload.queue],
        pol: payload.pol.trim().toUpperCase() || 'VNSGN',
        polName: payload.pol.trim().toUpperCase() || 'VNSGN',
        pod: payload.pod.trim().toUpperCase() || 'MZMPM',
        podName: payload.pod.trim().toUpperCase() || 'MZMPM',
        etd: payload.etd || '2027-01-05',
        eta: '2027-01-29',
        siCutoff: `${payload.etd || '2027-01-05'} 12:00`,
        cyCutoff: `${payload.etd || '2027-01-05'} 18:00`,
        teu: Math.max(1, payload.teu || 2),
        containerSummary: `${Math.max(1, Math.ceil((payload.teu || 2) / 2))} × 40HC`,
        allocations: [{ type: '40HC', count: Math.max(1, Math.ceil((payload.teu || 2) / 2)), teu: Math.max(1, payload.teu || 2), color: '#0EA5E9' }],
        status: 'BOOKED',
        readinessPct: 72,
        customsStage: 'DOC_PREP',
        customsRefNo: `DRAFT-${String(Math.floor(100000 + Math.random() * 899999))}`,
        incoterms: 'CIF',
        assignedPic: 'Minh Anh',
      };
      if (USE_SUPABASE) {
        // const { data, error } = await supabase.from('shipments').insert(shipment).select().single();
        // if (error) throw error;
        // return data;
      }
      const snap = readLocalSnapshot();
      snap.shipments.unshift(shipment);
      writeLocalSnapshot(snap);
      return shipment;
    }

    const prospect: Prospect = {
      id: `prp-${Date.now()}`,
      companyName: payload.companyName.trim(),
      province: payload.province.trim() || 'Cần Thơ',
      category: payload.category,
      stage: 'IDENTIFIED',
      estimatedTeuMonth: Math.max(1, payload.estimatedTeuMonth || 10),
      primaryLane: payload.primaryLane.trim() || 'VNSGN → NLRTM',
      contactName: payload.contactName.trim() || 'Export Desk',
      contactEmail: payload.contactEmail.trim() || 'export@company.vn',
      contactPhone: '+84 900 000 000',
      lastTouch: new Date().toISOString().slice(0, 10),
      nextStep: 'Schedule intro rate call',
      queues: ['dbscl_non_fruit'],
    };
    if (USE_SUPABASE) {
      // const { data, error } = await supabase.from('prospects').insert(prospect).select().single();
      // if (error) throw error;
      // return data;
    }
    const snap = readLocalSnapshot();
    snap.prospects.unshift(prospect);
    writeLocalSnapshot(snap);
    return prospect;
  },
};
