export type NavTabId =
  | 'overview'
  | 'shipments'
  | 'bl_trade'
  | 'customs'
  | 'schedules'
  | 'prospects'
  | 'ops_team';

export type QueueFilterId =
  | 'cross_trade_id_mz'
  | 'dbscl_non_fruit'
  | 'haiphong_feeder'
  | 'switch_bl_queue';

export type GlassTheme = 'light' | 'dark';

export type ShipmentStatus =
  | 'BOOKED'
  | 'GATE_IN'
  | 'ON_WATER'
  | 'SWITCH_PENDING'
  | 'CUSTOMS_HOLD'
  | 'RELEASED'
  | 'ARRIVED';

export type TradeLegType = 'EXPORT' | 'CROSS_TRADE' | 'FEEDER' | 'RE_EXPORT';

export type BlTaskCategory =
  | 'SI_SUBMIT'
  | 'DRAFT_BL'
  | 'SWITCH_BL'
  | 'TELEX_RELEASE'
  | 'CO_FORM_D'
  | 'PHYTOSANITARY'
  | 'INVOICE_PACKING';

export type CustomsStage =
  | 'DOC_PREP'
  | 'ECUS_FILED'
  | 'GREEN_LANE'
  | 'YELLOW_LANE'
  | 'RED_LANE'
  | 'CLEARED';

export type ScheduleEventType = 'SAILING' | 'SI_CUTOFF' | 'VGM_CUTOFF' | 'CY_CUTOFF' | 'SWITCH_BL_DEADLINE';

export type ProspectCategory = 'seafood' | 'rice' | 'packaging' | 'wood_craft';

export type ProspectStage = 'IDENTIFIED' | 'CONTACTED' | 'QUOTED' | 'TRIAL_BOOKING' | 'ACTIVE';

export type OpsThreadRole = 'carrier_desk' | 'customs_broker' | 'overseas_agent';

export interface CrossTradeParty {
  label: 'Origin Shipper' | 'Intermediate Factory' | 'Final Consignee';
  companyName: string;
  maskedName: string;
  country: string;
  city: string;
  taxId?: string;
}

export interface CrossTradeRoute {
  enabled: boolean;
  originPort: string;
  originPortName: string;
  intermediatePort: string;
  intermediatePortName: string;
  finalPort: string;
  finalPortName: string;
  switchBlAtPort: string;
  parties: [CrossTradeParty, CrossTradeParty, CrossTradeParty];
  blindBlInstructions: string;
}

export interface ContainerAllocationSegment {
  type: '40HC' | '40RF' | '20GP' | 'LCL';
  count: number;
  teu: number;
  color: string;
}

export interface Shipment {
  id: string;
  bookingNo: string;
  blNo: string;
  switchBlNo?: string;
  vessel: string;
  voyage: string;
  carrier: string;
  commodity: string;
  tradeType: TradeLegType;
  queues: QueueFilterId[];
  pol: string;
  polName: string;
  pod: string;
  podName: string;
  etd: string;
  eta: string;
  siCutoff: string;
  cyCutoff: string;
  teu: number;
  containerSummary: string;
  allocations: ContainerAllocationSegment[];
  status: ShipmentStatus;
  readinessPct: number;
  crossTrade?: CrossTradeRoute;
  customsStage: CustomsStage;
  customsRefNo: string;
  incoterms: string;
  assignedPic: string;
  notes?: string;
}

export interface BlDocumentTask {
  id: string;
  shipmentId: string;
  bookingNo: string;
  title: string;
  category: BlTaskCategory;
  dueAt: string;
  owner: string;
  completed: boolean;
  priority: 'HIGH' | 'NORMAL';
  partyScope?: 'ORIGIN' | 'INTERMEDIATE' | 'DESTINATION';
}

export interface CustomsClearanceItem {
  id: string;
  shipmentId: string;
  bookingNo: string;
  documentName: string;
  channel: 'GREEN' | 'YELLOW' | 'RED';
  status: 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'ACTION_REQUIRED';
  updatedAt: string;
  officerNote?: string;
}

export interface ScheduleEvent {
  id: string;
  shipmentId: string;
  bookingNo: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  type: ScheduleEventType;
  title: string;
  vessel: string;
  port: string;
  carrier: string;
  queues: QueueFilterId[];
  detail: string;
}

export interface Prospect {
  id: string;
  companyName: string;
  province: string;
  category: ProspectCategory;
  stage: ProspectStage;
  estimatedTeuMonth: number;
  primaryLane: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  lastTouch: string;
  nextStep: string;
  queues: QueueFilterId[];
}

export interface OpsMessage {
  id: string;
  threadId: string;
  senderName: string;
  senderSide: 'me' | 'partner';
  timestamp: string;
  body: string;
  bookingRef?: string;
}

export interface OpsThread {
  id: string;
  role: OpsThreadRole;
  name: string;
  org: string;
  subtitle: string;
  online: boolean;
  unread: number;
  quickReplies: string[];
  queues: QueueFilterId[];
}

export interface WeeklyTeuPoint {
  week: string;
  teu: number;
  crossTradeTeu: number;
  feederTeu: number;
  target: number;
}

export interface ActivityItem {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  tone: 'neutral' | 'info' | 'success' | 'warning';
  queues: QueueFilterId[];
}

export interface QuickCreateBookingInput {
  kind: 'booking';
  bookingNo: string;
  carrier: string;
  vessel: string;
  commodity: string;
  pol: string;
  pod: string;
  etd: string;
  teu: number;
  queue: QueueFilterId;
}

export interface QuickCreateProspectInput {
  kind: 'prospect';
  companyName: string;
  province: string;
  category: ProspectCategory;
  estimatedTeuMonth: number;
  primaryLane: string;
  contactName: string;
  contactEmail: string;
}

export type QuickCreatePayload = QuickCreateBookingInput | QuickCreateProspectInput;

export interface FreightSnapshot {
  shipments: Shipment[];
  blDocumentTasks: BlDocumentTask[];
  customsItems: CustomsClearanceItem[];
  schedules: ScheduleEvent[];
  prospects: Prospect[];
  opsThreads: OpsThread[];
  opsMessages: OpsMessage[];
  weeklyTeu: WeeklyTeuPoint[];
  activities: ActivityItem[];
}
