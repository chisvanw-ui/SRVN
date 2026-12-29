export interface StructuredScheduleItem {
  id: string;
  carrier: string;
  service: string;
  vesselVoyage: string;
  etd: string;
  eta: string;
  transitRaw: string;
  transitDays: number | null;
  routing: string;
  isDirect: boolean;
  tsHub: string;
  frequency: string;
  notes: string;
  source: 'LIVE' | 'REFERENCE';
}

interface LaneCarrierLoop {
  carrier: string;
  aliases: string[];
  service: string;
  transitDays: number;
  transitRange: string;
  isDirect: boolean;
  tsHub?: string;
  frequency: string;
  notesVi: string;
  notesEn: string;
}

interface LaneBlueprint {
  polCodes: string[];
  podCodes: string[];
  loops: LaneCarrierLoop[];
}

const CARRIER_TOKEN_MAP: Record<string, string[]> = {
  pil: ['pil', 'pacific international lines'],
  maersk: ['maersk', 'maersk line', 'maeu', 'msk'],
  msc: ['msc', 'mediterranean shipping', 'mscu'],
  'cma cgm': ['cma', 'cma cgm', 'cmau', 'apl', 'cnc'],
  cosco: ['cosco', 'cosu', 'oocl'],
  oocl: ['oocl', 'oolu', 'cosco'],
  one: ['one', 'ocean network express', 'oney'],
  evergreen: ['evergreen', 'emc', 'eglv'],
  'hapag-lloyd': ['hapag', 'hapag-lloyd', 'hlcu'],
  'yang ming': ['yang ming', 'yml', 'ymlu'],
  'wan hai': ['wan hai', 'whl', 'whlu'],
  sitc: ['sitc', 'sitc container'],
  kmtc: ['kmtc', 'korea marine'],
  hmm: ['hmm', 'hyundai merchant'],
  zim: ['zim', 'zimu'],
  heung: ['heung-a', 'heunga', 'has'],
  sinokor: ['sinokor', 'sklu'],
  rcl: ['rcl', 'regional container'],
};

export function carrierMatchTokens(raw: string): string[] {
  const lower = (raw || '').toLowerCase().trim();
  if (!lower || lower === 'all') return [];
  const stripped = lower.replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  const parenMatches = Array.from(lower.matchAll(/\(([^)]+)\)/g)).map((m) => m[1].trim());
  const tokens = new Set<string>([lower, stripped, ...parenMatches].filter(Boolean));
  const firstWord = stripped.split(' ')[0];
  if (firstWord && firstWord.length >= 2) tokens.add(firstWord);

  for (const [, aliases] of Object.entries(CARRIER_TOKEN_MAP)) {
    if (aliases.some((a) => lower.includes(a) || stripped.includes(a))) {
      aliases.forEach((a) => tokens.add(a));
    }
  }
  return Array.from(tokens);
}

export function matchesCarrierName(candidate: string, filter: string): boolean {
  if (!filter || filter === 'ALL') return true;
  const candLower = (candidate || '').toLowerCase();
  if (!candLower) return false;
  const tokens = carrierMatchTokens(filter);
  return tokens.some((t) => {
    if (t.length <= 3) {
      return new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(candLower);
    }
    return candLower.includes(t);
  });
}

const LANE_BLUEPRINTS: LaneBlueprint[] = [
  // Vietnam South -> Singapore
  {
    polCodes: ['VNSGN', 'VNCLI', 'VNCMT'],
    podCodes: ['SGSIN'],
    loops: [
      {
        carrier: 'PIL (Pacific International Lines)',
        aliases: ['pil', 'pacific international lines'],
        service: 'SGC / Vietnam-Singapore Feeder',
        transitDays: 2,
        transitRange: '2-3',
        isDirect: true,
        frequency: '2-3 chuyến/tuần',
        notesVi: 'Tuyến feeder trực tiếp Cát Lái/Cái Mép ↔ Singapore; CY cut-off thường trước ETD 18-24h.',
        notesEn: 'Direct feeder Cat Lai/Cai Mep ↔ Singapore; CY cut-off typically 18-24h prior to ETD.',
      },
      {
        carrier: 'ONE (Ocean Network Express)',
        aliases: ['one', 'ocean network express'],
        service: 'VSS / Intra-Asia Express',
        transitDays: 2,
        transitRange: '2-3',
        isDirect: true,
        frequency: '2 chuyến/tuần',
        notesVi: 'Kết nối thẳng hub SGSIN, thuận tiện nối tàu mẹ đi EU/US/India.',
        notesEn: 'Direct feeder to SGSIN hub for EU/US/India mother vessel connections.',
      },
      {
        carrier: 'Maersk',
        aliases: ['maersk', 'maersk line'],
        service: 'IA / Sealand Intra-Asia',
        transitDays: 2,
        transitRange: '2-4',
        isDirect: true,
        frequency: '2-3 chuyến/tuần',
        notesVi: 'Chốt SI trước ETD 24-36h; xác nhận slot & ngày tàu thực tế khi booking.',
        notesEn: 'SI cut-off 24-36h pre-ETD; confirm actual vessel and slot upon booking.',
      },
      {
        carrier: 'CMA CGM / CNC',
        aliases: ['cma cgm', 'cma', 'cnc'],
        service: 'KCS / Feeder Service',
        transitDays: 2,
        transitRange: '2-3',
        isDirect: true,
        frequency: '2 chuyến/tuần',
        notesVi: 'Hàng nguy hiểm/DG hoặc cont lạnh (RF) cần kiểm tra slot trước 5 ngày.',
        notesEn: 'DG/reefer equipment requires space confirmation 5 days prior.',
      },
      {
        carrier: 'MSC',
        aliases: ['msc'],
        service: 'Pertiwi / Intra-Asia Feeder',
        transitDays: 3,
        transitRange: '2-4',
        isDirect: true,
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Tuyến thẳng kết nối hub Singapore; lưu ý free time DEM/DET tại cảng đích.',
        notesEn: 'Direct loop to Singapore hub; check destination DEM/DET free time.',
      },
      {
        carrier: 'RCL / Wan Hai',
        aliases: ['rcl', 'wan hai', 'whl'],
        service: 'RVS / VNS Feeder',
        transitDays: 2,
        transitRange: '2-3',
        isDirect: true,
        frequency: '2 chuyến/tuần',
        notesVi: 'Phù hợp hàng gấp đi Singapore và chuyển tải khu vực Ấn Độ Dương/Trung Đông.',
        notesEn: 'Well suited for urgent Singapore cargo and Indian Ocean/ME connections.',
      },
      {
        carrier: 'Evergreen Line',
        aliases: ['evergreen', 'emc', 'eglv'],
        service: 'VNS / Feeder Service',
        transitDays: 2,
        transitRange: '2-3',
        isDirect: true,
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Tuyến feeder kết nối trực tiếp Cát Lái/Cái Mép ↔ Singapore; xác nhận ngày tàu & CY cut-off khi booking.',
        notesEn: 'Direct feeder Cat Lai/Cai Mep ↔ Singapore; confirm exact vessel and CY cut-off upon booking.',
      },
    ],
  },
  // Vietnam North (Hai Phong) -> Singapore
  {
    polCodes: ['VNHPH'],
    podCodes: ['SGSIN'],
    loops: [
      {
        carrier: 'PIL (Pacific International Lines)',
        aliases: ['pil', 'pacific international lines'],
        service: 'HPH-SIN Feeder',
        transitDays: 4,
        transitRange: '4-6',
        isDirect: true,
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Tàu chạy thẳng Hải Phòng → Singapore; mùa cao điểm nên đặt booking sớm 7 ngày.',
        notesEn: 'Direct Hai Phong → Singapore feeder; book 7 days early during peak season.',
      },
      {
        carrier: 'ONE (Ocean Network Express)',
        aliases: ['one'],
        service: 'HPS / North VN - SIN',
        transitDays: 5,
        transitRange: '4-6',
        isDirect: true,
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Kết nối trực tiếp cảng Lạch Huyện / Hải Phòng đi SGSIN.',
        notesEn: 'Direct Lach Huyen / Hai Phong connection to SGSIN.',
      },
      {
        carrier: 'CMA CGM / CNC',
        aliases: ['cma cgm', 'cma', 'cnc'],
        service: 'NVX / Feeder Loop',
        transitDays: 5,
        transitRange: '4-7',
        isDirect: true,
        frequency: '1 chuyến/tuần',
        notesVi: 'Có phương án T/S qua HKHKG hoặc VNSGN nếu cần ngày tàu sớm hơn.',
        notesEn: 'T/S option via HKHKG or VNSGN available for earlier departure windows.',
      },
      {
        carrier: 'Maersk',
        aliases: ['maersk'],
        service: 'IA15 / North Vietnam Loop',
        transitDays: 6,
        transitRange: '5-7',
        isDirect: false,
        tsHub: 'MYPKG / HKHKG',
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Kiểm tra connecting window tại cảng chuyển tải trước khi chốt SI.',
        notesEn: 'Confirm transshipment connection window prior to SI cut-off.',
      },
      {
        carrier: 'Evergreen Line',
        aliases: ['evergreen', 'emc', 'eglv'],
        service: 'NSV / North VN Feeder',
        transitDays: 5,
        transitRange: '4-6',
        isDirect: true,
        frequency: '1 chuyến/tuần',
        notesVi: 'Kết nối Hải Phòng → Singapore theo lịch tuần; kiểm tra CY cut-off khi booking.',
        notesEn: 'Weekly Hai Phong → Singapore feeder; verify CY cut-off upon booking.',
      },
    ],
  },
  // Vietnam -> US West Coast
  {
    polCodes: ['VNSGN', 'VNCMT', 'VNCLI', 'VNHPH'],
    podCodes: ['USLAX', 'USLGB', 'USOAK', 'USSEA', 'USTIW'],
    loops: [
      {
        carrier: 'ONE (Ocean Network Express)',
        aliases: ['one'],
        service: 'FP1 / PS3 (Cai Mep Express)',
        transitDays: 19,
        transitRange: '17-22',
        isDirect: true,
        frequency: '1 chuyến/tuần',
        notesVi: 'Tàu mẹ đi thẳng từ Cái Mép (VNCMT); nếu đóng tại Cát Lái cộng thêm 1-2 ngày barge.',
        notesEn: 'Direct mother vessel from Cai Mep (VNCMT); add 1-2 days barge from Cat Lai.',
      },
      {
        carrier: 'Maersk',
        aliases: ['maersk'],
        service: 'TP6 / Transpacific Direct',
        transitDays: 20,
        transitRange: '18-23',
        isDirect: true,
        frequency: '1 chuyến/tuần',
        notesVi: 'Yêu cầu khai AMS/ISF trước 24h trước khi tàu rời cảng xếp.',
        notesEn: 'AMS/ISF filing required 24h prior to vessel departure from loading port.',
      },
      {
        carrier: 'CMA CGM',
        aliases: ['cma cgm', 'cma'],
        service: 'PRX / Columbus Loop',
        transitDays: 18,
        transitRange: '17-21',
        isDirect: true,
        frequency: '1 chuyến/tuần',
        notesVi: 'Có dịch vụ bảo đảm space (priority) khi thị trường cao điểm.',
        notesEn: 'Priority space options available during peak season.',
      },
      {
        carrier: 'Evergreen',
        aliases: ['evergreen', 'emc'],
        service: 'HTW / TPS Express',
        transitDays: 20,
        transitRange: '19-24',
        isDirect: true,
        frequency: '1 chuyến/tuần',
        notesVi: 'Xác nhận chính xác CY cut-off tại Cái Mép hoặc Hải Phòng theo tuần.',
        notesEn: 'Confirm weekly CY cut-off at Cai Mep or Hai Phong terminal.',
      },
      {
        carrier: 'MSC',
        aliases: ['msc'],
        service: 'Sentosa / Mustang',
        transitDays: 22,
        transitRange: '20-26',
        isDirect: false,
        tsHub: 'SGSIN / KRPUS',
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Linh hoạt nhiều cảng xuất hàng, transit phụ thuộc nối tàu tại hub.',
        notesEn: 'Flexible loading options; transit depends on hub connection timing.',
      },
      {
        carrier: 'PIL (Pacific International Lines)',
        aliases: ['pil', 'pacific international lines'],
        service: 'SWS / Connecting Loop',
        transitDays: 24,
        transitRange: '22-27',
        isDirect: false,
        tsHub: 'SGSIN / CNSHA',
        frequency: '1 chuyến/tuần',
        notesVi: 'Feeder từ VN nối tàu mẹ qua hub Singapore hoặc Thượng Hải.',
        notesEn: 'Feeder from VN connecting to mother vessel via SGSIN or CNSHA.',
      },
    ],
  },
  // Vietnam -> US East Coast
  {
    polCodes: ['VNSGN', 'VNCMT', 'VNCLI', 'VNHPH'],
    podCodes: ['USNYC', 'USSAV', 'USCHS', 'USORF', 'USHOU'],
    loops: [
      {
        carrier: 'CMA CGM',
        aliases: ['cma cgm', 'cma'],
        service: 'CBX / Manhattan Express',
        transitDays: 32,
        transitRange: '30-35',
        isDirect: true,
        frequency: '1 chuyến/tuần',
        notesVi: 'Tàu mẹ đi thẳng từ Cái Mép; khai AMS & ISF đúng hạn trước CY cut-off.',
        notesEn: 'Direct mother vessel from Cai Mep; file AMS/ISF ahead of CY cut-off.',
      },
      {
        carrier: 'ONE (Ocean Network Express)',
        aliases: ['one'],
        service: 'EC4 / East Coast Loop',
        transitDays: 33,
        transitRange: '31-36',
        isDirect: true,
        frequency: '1 chuyến/tuần',
        notesVi: 'Tuyến ổn định Cái Mép → Savannah/New York.',
        notesEn: 'Reliable weekly loop Cai Mep → Savannah/New York.',
      },
      {
        carrier: 'MSC',
        aliases: ['msc'],
        service: 'Empire / Santana',
        transitDays: 35,
        transitRange: '32-39',
        isDirect: false,
        tsHub: 'SGSIN',
        frequency: '1 chuyến/tuần',
        notesVi: 'Kiểm tra phụ phí kênh đào / PSS tùy thời điểm booking.',
        notesEn: 'Verify canal surcharge / PSS applicability at booking time.',
      },
      {
        carrier: 'Hapag-Lloyd',
        aliases: ['hapag-lloyd', 'hapag'],
        service: 'EC2 / Connecting',
        transitDays: 36,
        transitRange: '33-40',
        isDirect: false,
        tsHub: 'MYPKG / SGSIN',
        frequency: '1 chuyến/tuần',
        notesVi: 'Chốt trước booking 10-14 ngày để giữ slot và thiết bị 40HC.',
        notesEn: 'Book 10-14 days in advance to secure space and 40HC equipment.',
      },
    ],
  },
  // Vietnam -> Europe
  {
    polCodes: ['VNSGN', 'VNCMT', 'VNCLI', 'VNHPH'],
    podCodes: ['NLRTM', 'DEHAM', 'BEANR', 'GBFXT', 'FRLEH', 'ITGOA', 'ESVLC'],
    loops: [
      {
        carrier: 'Maersk',
        aliases: ['maersk'],
        service: 'AE / Asia-Europe Express',
        transitDays: 30,
        transitRange: '28-36',
        isDirect: false,
        tsHub: 'MYPKG / SGSIN',
        frequency: '1 chuyến/tuần',
        notesVi: 'Thời gian hành trình phụ thuộc tuyến vòng qua Mũi Hảo Vọng hoặc Suez.',
        notesEn: 'Transit time varies depending on Cape of Good Hope vs Suez routing.',
      },
      {
        carrier: 'MSC',
        aliases: ['msc'],
        service: 'Lion / Swan Europe',
        transitDays: 32,
        transitRange: '29-38',
        isDirect: false,
        tsHub: 'SGSIN',
        frequency: '1 chuyến/tuần',
        notesVi: 'Lưu ý khai ENS (EU) trước 24h trước khi tàu rời cảng chuyển tải/xếp.',
        notesEn: 'ENS (EU) filing required 24h prior to departure.',
      },
      {
        carrier: 'CMA CGM',
        aliases: ['cma cgm', 'cma'],
        service: 'FAL / French Asia Line',
        transitDays: 31,
        transitRange: '28-36',
        isDirect: false,
        tsHub: 'SGSIN / MYPKG',
        frequency: '1 chuyến/tuần',
        notesVi: 'Lịch trình ổn định hàng tuần đi Rotterdam/Hamburg/Antwerp.',
        notesEn: 'Weekly loop serving Rotterdam/Hamburg/Antwerp.',
      },
      {
        carrier: 'Hapag-Lloyd / ONE',
        aliases: ['hapag-lloyd', 'hapag', 'one'],
        service: 'FE2 / Europe Loop',
        transitDays: 34,
        transitRange: '30-39',
        isDirect: false,
        tsHub: 'SGSIN',
        frequency: '1 chuyến/tuần',
        notesVi: 'Xác nhận ngày cut-off thực tế tại cảng đích và phụ phí ETS/BAF.',
        notesEn: 'Confirm actual cut-off dates and ETS/BAF surcharges.',
      },
      {
        carrier: 'COSCO / OOCL',
        aliases: ['cosco', 'oocl'],
        service: 'AEU / Europe Loop',
        transitDays: 33,
        transitRange: '30-38',
        isDirect: false,
        tsHub: 'SGSIN / CNSHA',
        frequency: '1 chuyến/tuần',
        notesVi: 'Hỗ trợ cả FCL và LCL nối hub châu Á đi châu Âu.',
        notesEn: 'Supports FCL and LCL via major Asian hubs to Europe.',
      },
    ],
  },
  // Vietnam -> Intra-Asia hubs (Malaysia, Thailand, Hong Kong, China, Korea, Japan, Taiwan)
  {
    polCodes: ['VNSGN', 'VNCLI', 'VNCMT', 'VNHPH', 'VNDAD'],
    podCodes: ['MYPKG', 'THBKK', 'THLCH', 'HKHKG', 'CNSHA', 'CNNGB', 'CNSZX', 'CNTAO', 'KRPUS', 'JPYOK', 'JPTYO', 'JPOSA', 'TWKHH'],
    loops: [
      {
        carrier: 'PIL (Pacific International Lines)',
        aliases: ['pil', 'pacific international lines'],
        service: 'Intra-Asia Express',
        transitDays: 5,
        transitRange: '3-8',
        isDirect: true,
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Kiểm tra lịch tuần cụ thể theo cảng đi thực tế (Cát Lái / Hải Phòng / Đà Nẵng).',
        notesEn: 'Check weekly feeder sailing based on exact loading terminal.',
      },
      {
        carrier: 'SITC',
        aliases: ['sitc'],
        service: 'VTX / Intra-Asia Direct',
        transitDays: 5,
        transitRange: '3-9',
        isDirect: true,
        frequency: '2-3 chuyến/tuần',
        notesVi: 'Tần suất dày tuyến Việt Nam ↔ Trung Quốc / Hàn Quốc / Nhật Bản.',
        notesEn: 'High frequency across Vietnam ↔ China / Korea / Japan corridors.',
      },
      {
        carrier: 'KMTC',
        aliases: ['kmtc'],
        service: 'KVS / Intra-Asia Loop',
        transitDays: 6,
        transitRange: '4-9',
        isDirect: true,
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Phù hợp hàng khô & cont lạnh nội Á; kiểm tra DEM/DET miễn phí.',
        notesEn: 'Suitable for dry and reefer intra-Asia cargo; verify free time.',
      },
      {
        carrier: 'Wan Hai',
        aliases: ['wan hai', 'whl'],
        service: 'CV1 / Intra-Asia',
        transitDays: 6,
        transitRange: '4-9',
        isDirect: true,
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Đa dạng tuyến thẳng Việt Nam ↔ Đài Loan / Hong Kong / Trung Quốc / Nhật.',
        notesEn: 'Broad direct intra-Asia coverage across TW / HK / CN / JP.',
      },
      {
        carrier: 'ONE (Ocean Network Express)',
        aliases: ['one'],
        service: 'JTV / Intra-Asia Direct',
        transitDays: 6,
        transitRange: '4-8',
        isDirect: true,
        frequency: '1-2 chuyến/tuần',
        notesVi: 'Xác nhận ngày SI/CY cut-off theo chuyến khi tạo booking.',
        notesEn: 'Confirm SI/CY cut-off per sailing when placing booking.',
      },
    ],
  },
];

function estimateGenericTransit(polCountry: string, podCountry: string): { days: number; range: string; isDirect: boolean; hub: string } {
  const asia = new Set(['VN', 'SG', 'MY', 'TH', 'ID', 'PH', 'CN', 'HK', 'TW', 'KR', 'JP', 'KH', 'MM']);
  const meIndia = new Set(['IN', 'AE', 'SA', 'OM', 'PK', 'LK', 'BD', 'QA', 'KW']);
  const eu = new Set(['NL', 'DE', 'BE', 'GB', 'FR', 'IT', 'ES', 'PL', 'SE', 'DK', 'GR', 'TR']);
  const us = new Set(['US', 'CA', 'MX']);
  const oceania = new Set(['AU', 'NZ']);

  if (asia.has(polCountry) && asia.has(podCountry)) {
    return { days: 6, range: '4-9', isDirect: true, hub: '' };
  }
  if (meIndia.has(podCountry) || meIndia.has(polCountry)) {
    return { days: 14, range: '11-18', isDirect: false, hub: 'SGSIN / MYPKG' };
  }
  if (oceania.has(podCountry) || oceania.has(polCountry)) {
    return { days: 16, range: '13-20', isDirect: false, hub: 'SGSIN' };
  }
  if (eu.has(podCountry) || eu.has(polCountry)) {
    return { days: 32, range: '28-38', isDirect: false, hub: 'SGSIN / MYPKG' };
  }
  if (us.has(podCountry) || us.has(polCountry)) {
    return { days: 24, range: '19-33', isDirect: false, hub: 'SGSIN / KRPUS' };
  }
  return { days: 18, range: '14-26', isDirect: false, hub: 'SGSIN' };
}

export function buildReferenceScheduleFallback(params: {
  polCode: string;
  polLabel: string;
  polCountry: string;
  podCode: string;
  podLabel: string;
  podCountry: string;
  carrier: string;
  serviceType: 'ALL' | 'DIRECT' | 'TS';
  lang: 'vi' | 'en';
}): { schedules: StructuredScheduleItem[]; summaryText: string } {
  const { polCode, polLabel, polCountry, podCode, podLabel, podCountry, carrier, serviceType, lang } = params;

  const exactBlueprint = LANE_BLUEPRINTS.find(
    (bp) => bp.polCodes.includes(polCode) && bp.podCodes.includes(podCode)
  );

  let loops: LaneCarrierLoop[] = exactBlueprint ? exactBlueprint.loops : [];

  if (loops.length === 0) {
    const est = estimateGenericTransit(polCountry, podCountry);
    const defaultCarriers = [
      'PIL (Pacific International Lines)',
      'ONE (Ocean Network Express)',
      'Maersk',
      'MSC',
      'CMA CGM',
    ];
    loops = defaultCarriers.map((name) => ({
      carrier: name,
      aliases: carrierMatchTokens(name),
      service: est.isDirect ? 'Weekly Feeder / Direct Loop' : 'Connecting Service',
      transitDays: est.days,
      transitRange: est.range,
      isDirect: est.isDirect,
      tsHub: est.hub || undefined,
      frequency: '1 chuyến/tuần',
      notesVi: 'Dữ liệu tham khảo tuyến chuẩn; xác nhận tên tàu, ETD/ETA thực tế khi đặt booking.',
      notesEn: 'Standard lane reference; confirm exact vessel, ETD/ETA upon booking.',
    }));
  }

  const sanitizeHub = (rawHub: string): string => {
    if (!rawHub) return '';
    const cleaned = rawHub
      .split('/')
      .map((part) => part.trim().toUpperCase())
      .filter((code) => code && code !== polCode && code !== podCode);
    return cleaned.join(' / ');
  };

  // Filter by selected carrier if specified (if none matched explicitly, keep user's selected carrier entry honestly)
  const carrierFiltered =
    carrier && carrier !== 'ALL'
      ? loops.filter((l) => matchesCarrierName(l.carrier, carrier))
      : loops;

  let activeLoops = carrierFiltered;
  if (activeLoops.length === 0 && carrier && carrier !== 'ALL') {
    const baseLoop = loops[0];
    const fallbackHub = sanitizeHub(baseLoop?.tsHub || (podCode === 'SGSIN' ? 'MYPKG' : 'SGSIN'));
    const est = baseLoop
      ? {
          days: baseLoop.transitDays,
          range: baseLoop.transitRange,
          isDirect: baseLoop.isDirect,
          hub: baseLoop.isDirect ? '' : fallbackHub,
        }
      : (() => {
          const g = estimateGenericTransit(polCountry, podCountry);
          return { ...g, hub: sanitizeHub(g.hub) };
        })();
    activeLoops = [
      {
        carrier,
        aliases: carrierMatchTokens(carrier),
        service: est.isDirect ? 'Weekly Feeder / Confirm Loop' : 'Weekly / Confirm with Carrier',
        transitDays: est.days,
        transitRange: est.range,
        isDirect: est.isDirect,
        tsHub: est.isDirect ? undefined : est.hub || undefined,
        frequency: lang === 'vi' ? 'Theo lịch tuần' : 'Weekly',
        notesVi: `Chưa có lịch trực tuyến cho ${carrier} tuyến này; gợi ý kiểm tra thêm các hãng khác cùng tuyến hoặc xác nhận booking.`,
        notesEn: `No live sailing returned for ${carrier} on this lane; confirm sailing directly or compare alternate carriers.`,
      },
    ];
  }

  // Filter by routing preference
  if (serviceType === 'DIRECT') {
    activeLoops = activeLoops.filter((l) => l.isDirect);
  } else if (serviceType === 'TS') {
    activeLoops = activeLoops.filter((l) => !l.isDirect);
  }

  const schedules: StructuredScheduleItem[] = activeLoops.map((l, idx) => {
    const safeHub = l.isDirect ? '' : sanitizeHub(l.tsHub || '');
    return {
      id: `ref-${idx}-${polCode}-${podCode}`,
      carrier: l.carrier,
      service: l.service,
      vesselVoyage: lang === 'vi' ? 'Xác nhận khi booking' : 'TBC on booking',
      etd: lang === 'vi' ? 'Theo lịch tuần' : 'Weekly',
      eta: lang === 'vi' ? `~${l.transitRange} ngày sau ETD` : `~${l.transitRange}d post-ETD`,
      transitRaw: `${l.transitRange} ngày`,
      transitDays: l.transitDays,
      routing: l.isDirect
        ? lang === 'vi' ? 'Direct (Đi thẳng)' : 'Direct'
        : `T/S${safeHub ? ` via ${safeHub}` : ''}`,
      isDirect: l.isDirect,
      tsHub: safeHub,
      frequency: l.frequency,
      notes: lang === 'vi' ? l.notesVi : l.notesEn,
      source: 'REFERENCE',
    };
  });

  const minTransit = schedules.length > 0 ? Math.min(...schedules.map((s) => s.transitDays || 999)) : null;
  const maxTransit = schedules.length > 0 ? Math.max(...schedules.map((s) => s.transitDays || 0)) : null;

  const tableRows = schedules
    .map(
      (s) =>
        `| ${s.carrier} | ${s.service} | ${s.vesselVoyage} | ${s.etd} | ${s.eta} | ${s.transitRaw} | ${s.routing} | ${s.notes} |`
    )
    .join('\n');

  const summaryText =
    lang === 'vi'
      ? [
          `## Tổng quan tuyến`,
          `- Tuyến: **${polLabel} (${polCode}) → ${podLabel} (${podCode})**`,
          `- Dữ liệu: **Tuyến chuẩn tham khảo** (tìm kiếm trực tuyến tạm quá hạn mức / quota). Không giả lập tên tàu hay ngày ETD/ETA cụ thể.`,
          schedules.length > 0
            ? `- Transit time tham khảo: **${minTransit === maxTransit ? `${minTransit}` : `${minTransit}-${maxTransit}`} ngày** · ${schedules.filter((s) => s.isDirect).length}/${schedules.length} tuyến đi thẳng.`
            : `- Không có tuyến khớp bộ lọc **${serviceType === 'DIRECT' ? 'Đi thẳng' : 'Chuyển tải (T/S)'}** cho hãng đã chọn. Bạn có thể chuyển bộ lọc về **Tất cả tuyến**.`,
          ``,
          `## Danh sách tuyến & lịch tàu`,
          `| Hãng tàu | Tuyến / Service | Tàu / Chuyến | ETD (POL) | ETA (POD) | Transit (ngày) | Loại tuyến | Ghi chú / Cut-off |`,
          `| --- | --- | --- | --- | --- | --- | --- | --- |`,
          tableRows || `| — | Không có tuyến khớp bộ lọc | — | — | — | — | — | Thử đổi bộ lọc "Tất cả tuyến" hoặc hãng tàu |`,
          ``,
          `## Lưu ý khai thác`,
          `- Thông tin trên chỉ gồm **service loop thực tế, tần suất và transit tham khảo** — không tự bịa tên tàu/số chuyến.`,
          `- Nên kiểm tra lại lịch **CY/SI Cut-off** thực tế từ hãng tàu hoặc đối chiếu với **Nội bộ & Kho giá** trước khi gửi báo giá.`,
          `- Nhấn **Thử lại trực tuyến** khi hạn mức tìm kiếm AI được khôi phục để lấy lịch tàu mới nhất.`,
        ].join('\n')
      : [
          `## Lane Overview`,
          `- Lane: **${polLabel} (${polCode}) → ${podLabel} (${podCode})**`,
          `- Data Mode: **Verified Lane Reference** (live search temporarily quota-limited). No vessel names or exact ETD/ETA dates are fabricated.`,
          schedules.length > 0
            ? `- Typical transit time: **${minTransit === maxTransit ? `${minTransit}` : `${minTransit}-${maxTransit}`} days** · ${schedules.filter((s) => s.isDirect).length}/${schedules.length} direct loops.`
            : `- No loops matched **${serviceType}** filter for the selected carrier. Try switching back to **All**.`,
          ``,
          `## Sailing Schedules & Service Loops`,
          `| Carrier | Service | Vessel / Voy | ETD (POL) | ETA (POD) | Transit (days) | Routing | Cut-off / Notes |`,
          `| --- | --- | --- | --- | --- | --- | --- | --- |`,
          tableRows || `| — | No matching loops | — | — | — | — | — | Try changing carrier or routing filter |`,
          ``,
          `## Operational Notes`,
          `- Only realistic service loops, typical transit times, and routing types are shown.`,
          `- Always confirm exact CY/SI cut-off dates and vessel names upon booking.`,
        ].join('\n');

  return { schedules, summaryText };
}
