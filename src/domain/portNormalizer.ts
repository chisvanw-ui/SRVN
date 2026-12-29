import { GLOBAL_SEAPORTS, type GlobalPortEntry } from './globalCatalog.ts';

export interface PortNormalizationResult {
  code: string;
  label: string;
  countryCode: string;
  matched: boolean;
  raw: string;
  source: 'LOCODE' | 'ALIAS' | 'PARTIAL' | 'RAW';
}

export interface LaneValidationResult {
  pol: PortNormalizationResult;
  pod: PortNormalizationResult;
  swappedApplied: boolean;
  warning?: string;
}

const EXTRA_PORT_ENTRIES: Array<{
  code: string;
  label: string;
  countryCode: string;
  aliases: string[];
}> = [
  { code: 'MZMPM', label: 'Maputo', countryCode: 'MZ', aliases: ['maputo', 'mpm', 'mozambique'] },
  { code: 'MZBEW', label: 'Beira', countryCode: 'MZ', aliases: ['beira', 'bew'] },
  { code: 'MZNAC', label: 'Nacala', countryCode: 'MZ', aliases: ['nacala', 'nac'] },
  { code: 'VNSGN', label: 'TP.HCM / Cát Lái', countryCode: 'VN', aliases: ['tphcm', 'tp hcm', 'catlai', 'sp-itc', 'ben nghe', 'phuoc long', 'hiep phước', 'hiep phuoc', 'cat lai port', 'hochiminh'] },
  { code: 'VNCLI', label: 'Cái Mép / Vũng Tàu', countryCode: 'VN', aliases: ['caimep', 'cái mép - thị vải', 'cai mep thi vai', 'thi vai', 'cm', 'phu my', 'vungtau'] },
  { code: 'VNHPH', label: 'Hải Phòng', countryCode: 'VN', aliases: ['haiphong port', 'chua ve', 'green port', 'mpcp', 'mipec', 'tan vu', 'ndv', 'cang hai phong'] },
  { code: 'VNDAD', label: 'Đà Nẵng', countryCode: 'VN', aliases: ['cang da nang', 'tiensa'] },
  { code: 'CNSHA', label: 'Shanghai (Thượng Hải)', countryCode: 'CN', aliases: ['shg', 'waigaoqiao'] },
  { code: 'CNSZX', label: 'Shenzhen (Yantian / Shekou)', countryCode: 'CN', aliases: ['yt', 'sk', 'shenzen', 'yan tian', 'she kou', 'da chan bay', 'dcb'] },
  { code: 'CNNGB', label: 'Ningbo (Ninh Ba)', countryCode: 'CN', aliases: ['ning bo', 'beilun'] },
  { code: 'CNQIN', label: 'Qingdao (Thanh Đảo)', countryCode: 'CN', aliases: ['cnqdg', 'qing dao', 'tsingtao', 'qdg'] },
  { code: 'CNTXG', label: 'Tianjin / Xingang (Thiên Tân)', countryCode: 'CN', aliases: ['cntjn', 'tjn', 'xin gang'] },
  { code: 'CNGZG', label: 'Guangzhou / Nansha', countryCode: 'CN', aliases: ['cncan', 'nan sha', 'huang pu', 'canton'] },
  { code: 'USLAX', label: 'Los Angeles, CA', countryCode: 'US', aliases: ['l.a.', 'la/lb', 'losangeles', 'san pedro'] },
  { code: 'USLGB', label: 'Long Beach, CA', countryCode: 'US', aliases: ['longbeach'] },
  { code: 'USNYC', label: 'New York / New Jersey', countryCode: 'US', aliases: ['ny/nj', 'nynj', 'newark', 'elizabeth', 'usnew', 'usnyj'] },
  { code: 'THLCH', label: 'Laem Chabang', countryCode: 'TH', aliases: ['lcb', 'laemchabang'] },
  { code: 'MYPKG', label: 'Port Klang', countryCode: 'MY', aliases: ['pkl', 'portklang', 'north port', 'west port', 'westport', 'northport'] },
  { code: 'SGSIN', label: 'Singapore', countryCode: 'SG', aliases: ['sgp', 'sing', 'sporean'] },
  { code: 'IDJKT', label: 'Jakarta (Tanjung Priok)', countryCode: 'ID', aliases: ['priok', 'tj priok', 'tg priok', 'tanjungpriok'] },
  { code: 'IDSUB', label: 'Surabaya (Tanjung Perak)', countryCode: 'ID', aliases: ['sby', 'tj perak', 'tg perak'] },
  { code: 'INNSA', label: 'Nhava Sheva (JNPT)', countryCode: 'IN', aliases: ['nhava', 'nsa', 'bombay', 'inbom'] },
  { code: 'BDCGP', label: 'Chittagong / Chattogram', countryCode: 'BD', aliases: ['ctg', 'chitagong'] },
  { code: 'AEJEA', label: 'Jebel Ali (Dubai)', countryCode: 'AE', aliases: ['jebelali', 'dxb', 'aedxb'] },
  { code: 'DEHAM', label: 'Hamburg', countryCode: 'DE', aliases: ['hbg'] },
  { code: 'NLRTM', label: 'Rotterdam', countryCode: 'NL', aliases: ['rtd'] },
  { code: 'BEANR', label: 'Antwerp-Bruges', countryCode: 'BE', aliases: ['antwerpen', 'anvers'] },
  { code: 'GBFXT', label: 'Felixstowe', countryCode: 'GB', aliases: ['felixstow'] },
  { code: 'JPTYO', label: 'Tokyo', countryCode: 'JP', aliases: ['tky'] },
  { code: 'JPKOB', label: 'Kobe', countryCode: 'JP', aliases: ['ukb', 'jpukb'] },
  { code: 'KRPUS', label: 'Busan', countryCode: 'KR', aliases: ['psn'] },
  { code: 'KRINC', label: 'Incheon', countryCode: 'KR', aliases: ['inchon'] },
  { code: 'TWKHH', label: 'Kaohsiung', countryCode: 'TW', aliases: ['cao hung'] },
  { code: 'PHMNL', label: 'Manila', countryCode: 'PH', aliases: ['manila north', 'manila south', 'manila int'] },
  { code: 'KHSIH', label: 'Sihanoukville', countryCode: 'KH', aliases: ['khkos', 'kompong som'] },
  { code: 'KHPNH', label: 'Phnom Penh', countryCode: 'KH', aliases: ['phnompenh', 'pp'] },
  { code: 'VNHAN', label: 'Hà Nội (Nội Bài / ICD)', countryCode: 'VN', aliases: ['noibai', 'hn', 'hanoi icd', 'gia lam', 'tien son'] },
];

// Ambiguous 2-letter tokens that must NOT blindly map inside multi-word strings
const AMBIGUOUS_SHORT_TOKENS = new Set(['la', 'ny', 'cm', 'dn', 'sg', 'pp', 'hn', 'yt', 'sk']);

// Canonical LOCODE typo/variant remapping used by freight carriers
const LOCODE_REMAP: Record<string, string> = {
  CNQDG: 'CNQIN',
  CNTJN: 'CNTXG',
  CNCAN: 'CNGZG',
  JPUKB: 'JPKOB',
  KHKOS: 'KHSIH',
  AEDXB: 'AEJEA',
  INBOM: 'INNSA',
  USNEW: 'USNYC',
  USNYJ: 'USNYC',
  VNHAN: 'VNHAN',
  VNTCT: 'VNCLI',
  VNSGT: 'VNSGN',
};

export function stripDiacritics(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function cleanPortToken(input: string): string {
  return stripDiacritics(input)
    .replace(/^(pol|pod|from|to|ex|origin|dest|destination|final\s*dest|cang\s*di|cang\s*den|cang\s*xep|cang\s*do|tu|di|den|ve|port\s*of|port|cang)\s*[:=-]?\s*/i, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[,;:|/]+/g, ' ')
    .replace(/\b(port|terminal|icd|city|vietnam|vn|usa|us|china|cn|japan|jp|korea|kr|thailand|th|malaysia|my|indonesia|id|philippines|ph|germany|de|netherlands|nl|belgium|be|uk|france|fr|india|in|uae|australia|au|canada|ca|singapore|sg|taiwan|tw|bangladesh|bd)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface PortMeta {
  code: string;
  label: string;
  countryCode: string;
}

const PORT_BY_CODE = new Map<string, PortMeta>();
const EXACT_ALIAS_MAP = new Map<string, PortMeta>();
const SORTED_ALIASES: Array<{ key: string; meta: PortMeta }> = [];

function registerMeta(entry: Pick<GlobalPortEntry, 'code' | 'label' | 'countryCode'> & { aliases: string[] }) {
  const existing = PORT_BY_CODE.get(entry.code);
  const meta: PortMeta = existing || {
    code: entry.code,
    label: entry.label,
    countryCode: entry.countryCode,
  };
  if (!existing) {
    PORT_BY_CODE.set(entry.code, meta);
  }

  const candidates = new Set<string>([
    entry.code,
    entry.label,
    entry.label.split('(')[0] || '',
    ...entry.aliases,
  ]);

  for (const rawAlias of candidates) {
    const norm = stripDiacritics(rawAlias).replace(/[()/,.-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!norm || norm.length < 2) continue;
    if (!EXACT_ALIAS_MAP.has(norm)) {
      EXACT_ALIAS_MAP.set(norm, meta);
      if (norm.length >= 3 && !AMBIGUOUS_SHORT_TOKENS.has(norm)) {
        SORTED_ALIASES.push({ key: norm, meta });
      }
    }
  }
}

for (const entry of GLOBAL_SEAPORTS) {
  registerMeta(entry);
}
for (const entry of EXTRA_PORT_ENTRIES) {
  registerMeta(entry);
}
// Longest aliases first for precise substring matching
SORTED_ALIASES.sort((a, b) => b.key.length - a.key.length);

export function getPortMeta(code: string): PortMeta | undefined {
  const up = (code || '').trim().toUpperCase();
  const remapped = LOCODE_REMAP[up] || up;
  return PORT_BY_CODE.get(remapped);
}

/**
 * Deterministic normalization of a raw port string (name, Vietnamese alias, abbreviation, or UN/LOCODE)
 * into a canonical UN/LOCODE with label and match confidence metadata.
 */
export function normalizePortCode(rawInput: string | undefined | null): PortNormalizationResult {
  const raw = String(rawInput ?? '').trim();
  if (!raw) {
    return { code: '', label: '', countryCode: '', matched: false, raw: '', source: 'RAW' };
  }

  // 1. Check explicit 5-letter UN/LOCODE inside string (e.g. "Cat Lai (VNSGN)", "VNHPH / HPH", "POL: DEHAM")
  const locodeCandidates = raw.toUpperCase().match(/\b[A-Z]{5}\b/g) || [];
  for (const candidate of locodeCandidates) {
    const mapped = LOCODE_REMAP[candidate] || candidate;
    const meta = PORT_BY_CODE.get(mapped);
    if (meta) {
      return {
        code: meta.code,
        label: meta.label,
        countryCode: meta.countryCode,
        matched: true,
        raw,
        source: 'LOCODE',
      };
    }
  }

  // Check ICD-* codes used in Vietnam catalog
  const icdMatch = raw.toUpperCase().match(/\bICD-[A-Z]{2}\b/);
  if (icdMatch) {
    const meta = PORT_BY_CODE.get(icdMatch[0]);
    if (meta) {
      return {
        code: meta.code,
        label: meta.label,
        countryCode: meta.countryCode,
        matched: true,
        raw,
        source: 'LOCODE',
      };
    }
  }

  // 2. Exact match on full stripped text or cleaned core token or parenthetical text
  const fullNorm = stripDiacritics(raw).replace(/[()/,.-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const cleaned = cleanPortToken(raw);
  const parenMatches = Array.from(raw.matchAll(/\(([^)]+)\)/g)).map((m) =>
    stripDiacritics(m[1]).replace(/\s+/g, ' ').trim()
  );

  for (const probe of [fullNorm, cleaned, ...parenMatches]) {
    if (!probe) continue;
    const hit = EXACT_ALIAS_MAP.get(probe);
    if (hit) {
      return {
        code: hit.code,
        label: hit.label,
        countryCode: hit.countryCode,
        matched: true,
        raw,
        source: 'ALIAS',
      };
    }
  }

  // 3. Word-boundary longest-alias match on normalized full string (avoids partial word collisions)
  const padded = ` ${fullNorm} `;
  for (const { key, meta } of SORTED_ALIASES) {
    if (key.length < 4 && !/^(hph|hcm|dad|sin|pkg|btu|cgp|bkk|lcb|lch|jkt|sub|sby|mnl|tyo|yok|osa|ngo|pus|sha|ngb|tao|szx|xmn|rtm|ham|anr|fxt|leh|lax|lgb|nyc|sav|hou|mia|oak|van|syd|mel|akl|jea|jed|cmb|dur|mpm)$/.test(key)) {
      continue;
    }
    if (padded.includes(` ${key} `)) {
      return {
        code: meta.code,
        label: meta.label,
        countryCode: meta.countryCode,
        matched: true,
        raw,
        source: 'PARTIAL',
      };
    }
  }

  // 4. Fallback: if input itself is a clean 5-letter uppercase UN/LOCODE pattern (even if not in catalog)
  if (/^[A-Z]{5}$/.test(raw.toUpperCase())) {
    const mapped = LOCODE_REMAP[raw.toUpperCase()] || raw.toUpperCase();
    const meta = PORT_BY_CODE.get(mapped);
    if (meta) {
      return {
        code: meta.code,
        label: meta.label,
        countryCode: meta.countryCode,
        matched: true,
        raw,
        source: 'LOCODE',
      };
    }
    return {
      code: mapped,
      label: mapped,
      countryCode: mapped.slice(0, 2),
      matched: false,
      raw,
      source: 'LOCODE',
    };
  }

  // 5. Return uppercased raw string (do NOT silently fake VNSGN/USLAX)
  return {
    code: raw.toUpperCase().slice(0, 18),
    label: raw,
    countryCode: '',
    matched: false,
    raw,
    source: 'RAW',
  };
}

/**
 * Normalizes and validates a POL/POD pair against the source message text.
 * Detects explicit reversed POL/POD labels (e.g., "POD: X" and "POL: Y") or identical POL === POD.
 */
export function validateAndNormalizeLane(
  rawPol: string,
  rawPod: string,
  sourceText: string,
  lang: 'vi' | 'en' = 'vi'
): LaneValidationResult {
  let pol = normalizePortCode(rawPol);
  let pod = normalizePortCode(rawPod);
  let swappedApplied = false;
  let warning: string | undefined;

  // Detect explicit POL:/POD: tags in message text (handles messages that list POD before POL)
  if (sourceText && pol.matched && pod.matched && pol.code !== pod.code) {
    const normalizedSrc = stripDiacritics(sourceText);
    const explicitPolMatch = normalizedSrc.match(/\b(?:pol|origin|port of loading|cang di|cang xep)\s*[:=-]\s*([^\n;|,]{2,40})/i);
    const explicitPodMatch = normalizedSrc.match(/\b(?:pod|destination|final dest|port of discharge|cang den|cang do)\s*[:=-]\s*([^\n;|,]{2,40})/i);

    if (explicitPolMatch && explicitPodMatch) {
      const textPol = normalizePortCode(explicitPolMatch[1]);
      const textPod = normalizePortCode(explicitPodMatch[1]);
      // Only auto-swap when there's a SINGLE unambiguous pair in the message and it is exactly reversed
      const polTagCount = (normalizedSrc.match(/\b(?:pol|origin|port of loading|cang di|cang xep)\s*[:=-]/gi) || []).length;
      const podTagCount = (normalizedSrc.match(/\b(?:pod|destination|final dest|port of discharge|cang den|cang do)\s*[:=-]/gi) || []).length;
      if (
        polTagCount === 1 &&
        podTagCount === 1 &&
        textPol.matched &&
        textPod.matched &&
        textPol.code !== textPod.code &&
        pol.code === textPod.code &&
        pod.code === textPol.code
      ) {
        const tmp = pol;
        pol = pod;
        pod = tmp;
        swappedApplied = true;
        warning =
          lang === 'vi'
            ? `Đã tự hiệu chỉnh chiều POL/POD theo nhãn gốc trong tin nhắn (${pol.code} → ${pod.code}).`
            : `Auto-corrected POL/POD direction from explicit labels in message (${pol.code} → ${pod.code}).`;
      }
    }
  }

  if (pol.code && pod.code && pol.code === pod.code) {
    warning =
      lang === 'vi'
        ? `POL và POD trùng nhau (${pol.code}) — vui lòng kiểm tra lại.`
        : `POL and POD are identical (${pol.code}) — please verify.`;
  } else if (!pol.matched || !pod.matched) {
    const missingParts: string[] = [];
    if (!pol.matched) missingParts.push(`POL "${rawPol || '—'}"`);
    if (!pod.matched) missingParts.push(`POD "${rawPod || '—'}"`);
    warning =
      lang === 'vi'
        ? `Chưa nhận diện được mã chuẩn cho ${missingParts.join(', ')} — vui lòng kiểm tra hoặc đổi nhanh.`
        : `Unrecognized UN/LOCODE for ${missingParts.join(', ')} — please verify or swap.`;
  }

  return { pol, pod, swappedApplied, warning };
}

/**
 * Compacts noisy WhatsApp/Zalo/Email/Excel text while preserving every pricing line,
 * table structure, headers, footers, local charges, and validity dates.
 */
export function compactPricingMessage(rawText: string): string {
  if (!rawText) return '';
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n');

  const out: string[] = [];
  let prevBlank = false;

  for (const originalLine of lines) {
    const line = originalLine
      .replace(/\t+/g, ' | ')
      .replace(/[ \f\v]+/g, ' ')
      .trim();

    // Drop pure decorative divider lines (e.g. "---------", "==========", "**********")
    if (line && /^[-=_*~•·#]{5,}$/.test(line.replace(/\s+/g, ''))) {
      continue;
    }

    if (!line) {
      if (!prevBlank && out.length > 0) {
        out.push('');
      }
      prevBlank = true;
      continue;
    }

    prevBlank = false;
    out.push(line);
  }

  return out.join('\n').trim();
}
