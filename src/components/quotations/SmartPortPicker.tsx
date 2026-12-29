import React, { useMemo, useState, useRef, useEffect } from 'react';
import { Anchor, Search, X } from 'lucide-react';
import { GLOBAL_SEAPORTS } from '../../domain/globalCatalog';
import { normalizePortText } from '../../domain/portSearch';

interface SmartPortPickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  modeFilter?: 'ALL' | 'SEA' | 'TRUCKING';
}

const REGION_LABELS: Record<string, string> = {
  VIETNAM: 'Việt Nam',
  SEA: 'Đông Nam Á',
  EAST_ASIA: 'Đông Á',
  SOUTH_ASIA: 'Nam Á',
  MIDDLE_EAST: 'Trung Đông',
  EUROPE: 'Châu Âu',
  AMERICAS: 'Châu Mỹ',
  AFRICA: 'Châu Phi',
  OCEANIA: 'Châu Đại Dương',
};

export const SmartPortPicker: React.FC<SmartPortPickerProps> = ({
  value,
  onChange,
  placeholder = 'VD: VNSGN, Hải Phòng, Rotterdam...',
  modeFilter = 'ALL',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const results = useMemo(() => {
    const q = normalizePortText(query);
    const pool = GLOBAL_SEAPORTS.filter((p) => modeFilter === 'ALL' || p.type === modeFilter || p.region === 'VIETNAM');
    if (!q) return pool.slice(0, 24);
    return pool
      .filter((p) => {
        if (p.code.toLowerCase().includes(q)) return true;
        if (normalizePortText(p.label).includes(q)) return true;
        if (normalizePortText(p.country).includes(q)) return true;
        return p.aliases.some((a) => a.includes(q) || q.includes(a));
      })
      .slice(0, 28);
  }, [modeFilter, query]);

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            onChange(next);
            setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full pl-8 pr-7 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              onChange('');
              setOpen(true);
            }}
            aria-label="Clear port"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 max-h-64 overflow-y-auto rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 shadow-2xl divide-y divide-slate-100 dark:divide-slate-800/80">
          {results.length === 0 ? (
            <div className="px-3 py-3 text-[11px] text-slate-500">
              Không tìm thấy trong danh mục — vẫn có thể dùng mã tự nhập “{query}”.
            </div>
          ) : (
            results.map((p) => (
              <button
                key={p.code}
                type="button"
                onClick={() => {
                  setQuery(p.code);
                  onChange(p.code);
                  setOpen(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-blue-50/70 dark:hover:bg-blue-950/40 flex items-center justify-between gap-2 transition cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Anchor className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="font-mono font-bold text-[11px] text-slate-900 dark:text-white">{p.code}</span>
                    <span className="text-[11px] text-slate-700 dark:text-slate-200 truncate">{p.label}</span>
                  </div>
                </div>
                <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                  {p.countryCode} · {REGION_LABELS[p.region] || p.region}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
