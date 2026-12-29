import type { CurrencyCode, SurchargeItem } from './types';

export interface TruckingSurchargeTemplate {
  code: string;
  nameVi: string;
  nameEn: string;
  basis: SurchargeItem['basis'];
  currency: CurrencyCode;
  defaultBuy: number;
  defaultSell: number;
  category: 'HAULAGE' | 'PORT_DEPOT' | 'ADDON';
  noteVi: string;
  noteEn: string;
}

export const TRUCKING_SURCHARGE_TEMPLATES: TruckingSurchargeTemplate[] = [
  {
    code: 'LOLO',
    nameVi: 'Phí nâng / hạ container (Lift on / Lift off)',
    nameEn: 'Lift On / Lift Off (LO/LO)',
    basis: 'PER_CONTAINER',
    currency: 'VND',
    defaultBuy: 1650000,
    defaultSell: 2050000,
    category: 'PORT_DEPOT',
    noteVi: 'Tùy biểu phí cảng Cát Lái / Hải Phòng / Depot rỗng',
    noteEn: 'Subject to terminal/depot tariff receipt',
  },
  {
    code: 'INFRA',
    nameVi: 'Phí cơ sở hạ tầng cảng biển',
    nameEn: 'Port Infrastructure Fee',
    basis: 'PER_CONTAINER',
    currency: 'VND',
    defaultBuy: 500000,
    defaultSell: 550000,
    category: 'PORT_DEPOT',
    noteVi: 'Thu theo hóa đơn cảng / Sở GTVT (20DC: 250k, 40HC: 500k)',
    noteEn: 'Municipal port infrastructure charge per container',
  },
  {
    code: 'CHAS',
    nameVi: 'Phí lưu mooc / lưu rơ-mooc (Chassis Storage)',
    nameEn: 'Chassis Storage Fee (per day)',
    basis: 'PER_CONTAINER',
    currency: 'VND',
    defaultBuy: 2000000,
    defaultSell: 2500000,
    category: 'ADDON',
    noteVi: 'Phát sinh khi khách giữ mooc tại kho qua đêm',
    noteEn: 'Applies if trailer/chassis held overnight at factory',
  },
  {
    code: 'FUEL',
    nameVi: 'Phụ phí nhiên liệu đường bộ (BAF / Fuel)',
    nameEn: 'Road Fuel Surcharge',
    basis: 'PER_CONTAINER',
    currency: 'VND',
    defaultBuy: 450000,
    defaultSell: 580000,
    category: 'HAULAGE',
    noteVi: 'Điều chỉnh theo biến động giá dầu Diesel thực tế',
    noteEn: 'Indexed to regional diesel price fluctuations',
  },
  {
    code: 'TOLL',
    nameVi: 'Phí cầu đường BOT & cân tải trọng',
    nameEn: 'BOT Toll & Weighbridge Fee',
    basis: 'PER_CONTAINER',
    currency: 'VND',
    defaultBuy: 380000,
    defaultSell: 480000,
    category: 'HAULAGE',
    noteVi: 'Vé trạm thu phí BOT hai chiều & phiếu cân container',
    noteEn: 'Round-trip highway tolls and certified weigh slip',
  },
  {
    code: 'WAIT',
    nameVi: 'Phụ phí chờ đóng / trả hàng (sau 4h miễn phí)',
    nameEn: 'Waiting Time / Detention Fee',
    basis: 'PER_CONTAINER',
    currency: 'VND',
    defaultBuy: 300000,
    defaultSell: 400000,
    category: 'ADDON',
    noteVi: 'Tính theo giờ chờ phát sinh sau 4 giờ miễn phí tại kho',
    noteEn: 'Charged per hour beyond 4 hours free loading time',
  },
  {
    code: 'CLN',
    nameVi: 'Phí vệ sinh / sửa chữa nhỏ container',
    nameEn: 'Container Cleaning & Sweeping',
    basis: 'PER_CONTAINER',
    currency: 'VND',
    defaultBuy: 300000,
    defaultSell: 450000,
    category: 'PORT_DEPOT',
    noteVi: 'Thu theo biên bản hạ rỗng tại depot nếu có phát sinh',
    noteEn: 'Billed as per depot EIR receipt when required',
  },
  {
    code: 'INSP',
    nameVi: 'Phí kéo container kiểm hóa hải quan',
    nameEn: 'Customs Inspection Haulage',
    basis: 'PER_CONTAINER',
    currency: 'VND',
    defaultBuy: 1200000,
    defaultSell: 1600000,
    category: 'ADDON',
    noteVi: 'Áp dụng khi tờ khai luồng đỏ cần rút ruột / soi chiếu',
    noteEn: 'Applicable for red-lane physical customs inspection',
  },
];

export const TRUCKING_SURCHARGE_INDEX_SERIES = [
  { label: 'LOLO', nameVi: 'Nâng / Hạ cont', sharePct: 31, avgVnd: 1850000 },
  { label: 'CHAS', nameVi: 'Lưu mooc', sharePct: 22, avgVnd: 2250000 },
  { label: 'INSP', nameVi: 'Kéo kiểm hóa', sharePct: 16, avgVnd: 1400000 },
  { label: 'FUEL', nameVi: 'Phụ phí dầu', sharePct: 12, avgVnd: 520000 },
  { label: 'INFRA', nameVi: 'Hạ tầng cảng', sharePct: 9, avgVnd: 500000 },
  { label: 'TOLL', nameVi: 'BOT & Cân tải', sharePct: 6, avgVnd: 430000 },
  { label: 'WAIT', nameVi: 'Chờ đóng hàng', sharePct: 4, avgVnd: 350000 },
];
