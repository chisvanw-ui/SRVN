import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export interface CityPreset {
  id: string;
  labelVi: string;
  labelEn: string;
  lat: number;
  lon: number;
}

export const CITY_PRESETS: CityPreset[] = [
  { id: 'hcm', labelVi: 'TP.HCM', labelEn: 'Ho Chi Minh', lat: 10.8231, lon: 106.6297 },
  { id: 'bd', labelVi: 'Bình Dương', labelEn: 'Binh Duong', lat: 10.9804, lon: 106.6519 },
  { id: 'dn', labelVi: 'Đà Nẵng', labelEn: 'Da Nang', lat: 16.0544, lon: 108.2022 },
  { id: 'hp', labelVi: 'Hải Phòng', labelEn: 'Hai Phong', lat: 20.8449, lon: 106.6881 },
  { id: 'hn', labelVi: 'Hà Nội', labelEn: 'Hanoi', lat: 21.0285, lon: 105.8542 },
];

export type WeatherCondition =
  | 'clear_day'
  | 'clear_night'
  | 'partly_cloudy'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'storm'
  | 'snow';

export type WeatherFxOverride = 'live' | 'clear_day' | 'rain' | 'storm' | 'fog' | 'snow' | 'clear_night';

export interface WeatherSnapshot {
  temp: number;
  weatherCode: number;
  isDay: boolean;
  humidity?: number;
  windKmh?: number;
  cityId: string;
  cityLabelVi: string;
  cityLabelEn: string;
  fetchedAt: number;
}

const WEATHER_CACHE_KEY = 'sunrise_weather_cache_v1';
const WEATHER_CITY_KEY = 'sunrise_weather_city_v1';
const WEATHER_OVERRIDE_KEY = 'sunrise_weather_fx_override_v1';
const WEATHER_FX_ENABLED_KEY = 'sunrise_weather_fx_enabled_v1';
const CACHE_TTL_MS = 15 * 60 * 1000;

export function mapWmoToCondition(code: number, isDay: boolean): WeatherCondition {
  if (code === 0) return isDay ? 'clear_day' : 'clear_night';
  if (code === 1 || code === 2) return 'partly_cloudy';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return isDay ? 'partly_cloudy' : 'clear_night';
}

export function getConditionLabel(condition: WeatherCondition, lang: 'vi' | 'en'): string {
  const map: Record<WeatherCondition, { vi: string; en: string }> = {
    clear_day: { vi: 'Trời quang · Nắng', en: 'Clear & Sunny' },
    clear_night: { vi: 'Đêm quang sao', en: 'Clear Night' },
    partly_cloudy: { vi: 'Ít mây', en: 'Partly Cloudy' },
    overcast: { vi: 'Nhiều mây', en: 'Overcast' },
    fog: { vi: 'Sương mù', en: 'Foggy Mist' },
    drizzle: { vi: 'Mưa phùn', en: 'Light Drizzle' },
    rain: { vi: 'Mưa rào', en: 'Rainfall' },
    storm: { vi: 'Dông bão & Sấm', en: 'Thunderstorm' },
    snow: { vi: 'Tuyết rơi', en: 'Snowfall' },
  };
  return map[condition][lang];
}

function readCachedWeather(cityId: string): WeatherSnapshot | null {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeatherSnapshot;
    if (parsed.cityId !== cityId) return null;
    if (typeof parsed.temp !== 'number' || typeof parsed.fetchedAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

function readSavedCityId(): string {
  try {
    const id = localStorage.getItem(WEATHER_CITY_KEY);
    if (id && (id === 'geo' || CITY_PRESETS.some((c) => c.id === id))) {
      return id;
    }
  } catch {
    // ignore
  }
  return 'hcm';
}

function readSavedOverride(): WeatherFxOverride {
  try {
    const val = localStorage.getItem(WEATHER_OVERRIDE_KEY) as WeatherFxOverride | null;
    if (val && ['live', 'clear_day', 'rain', 'storm', 'fog', 'snow', 'clear_night'].includes(val)) {
      return val;
    }
  } catch {
    // ignore
  }
  return 'live';
}

function readSavedFxEnabled(): boolean {
  try {
    const val = localStorage.getItem(WEATHER_FX_ENABLED_KEY);
    if (val === '0') return false;
  } catch {
    // ignore
  }
  return true;
}

interface WeatherContextValue {
  selectedCityId: string;
  selectCity: (cityId: string) => void;
  weather: WeatherSnapshot | null;
  loading: boolean;
  refreshWeather: () => void;
  liveCondition: WeatherCondition;
  activeCondition: WeatherCondition;
  fxOverride: WeatherFxOverride;
  setFxOverride: (override: WeatherFxOverride) => void;
  fxEnabled: boolean;
  setFxEnabled: (enabled: boolean) => void;
  cityLabel: (lang: 'vi' | 'en') => string;
}

const WeatherContext = createContext<WeatherContextValue | null>(null);

export const WeatherProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [selectedCityId, setSelectedCityId] = useState<string>(() => readSavedCityId());
  const [weather, setWeather] = useState<WeatherSnapshot | null>(() => readCachedWeather(readSavedCityId()));
  const [loading, setLoading] = useState(false);
  const [fxOverride, setFxOverrideState] = useState<WeatherFxOverride>(() => readSavedOverride());
  const [fxEnabled, setFxEnabledState] = useState<boolean>(() => readSavedFxEnabled());

  const fetchWeather = useCallback(
    async (opts: { cityId: string; lat: number; lon: number; labelVi: string; labelEn: string; force?: boolean }) => {
      if (!opts.force) {
        const cached = readCachedWeather(opts.cityId);
        if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
          setWeather(cached);
          return;
        }
      }
      setLoading(true);
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${opts.lat.toFixed(4)}&longitude=${opts.lon.toFixed(
          4
        )}&current=temperature_2m,relative_humidity_2m,weather_code,is_day,wind_speed_10m&timezone=auto`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('weather_fetch_failed');
        const json = (await res.json()) as {
          current?: {
            temperature_2m?: number;
            relative_humidity_2m?: number;
            weather_code?: number;
            is_day?: number;
            wind_speed_10m?: number;
          };
        };
        const current = json.current;
        if (!current || typeof current.temperature_2m !== 'number') {
          throw new Error('weather_invalid_payload');
        }
        const snapshot: WeatherSnapshot = {
          temp: Math.round(current.temperature_2m),
          weatherCode: typeof current.weather_code === 'number' ? current.weather_code : 1,
          isDay: current.is_day !== 0,
          humidity: typeof current.relative_humidity_2m === 'number' ? Math.round(current.relative_humidity_2m) : undefined,
          windKmh: typeof current.wind_speed_10m === 'number' ? Math.round(current.wind_speed_10m) : undefined,
          cityId: opts.cityId,
          cityLabelVi: opts.labelVi,
          cityLabelEn: opts.labelEn,
          fetchedAt: Date.now(),
        };
        setWeather(snapshot);
        try {
          localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(snapshot));
        } catch {
          // ignore
        }
      } catch {
        // retain cached snapshot if offline
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const loadByCityId = useCallback(
    (cityId: string, force = false) => {
      if (cityId === 'geo' && 'geolocation' in navigator) {
        setLoading(true);
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            void fetchWeather({
              cityId: 'geo',
              lat: pos.coords.latitude,
              lon: pos.coords.longitude,
              labelVi: 'Vị trí hiện tại',
              labelEn: 'Current location',
              force,
            });
          },
          () => {
            setSelectedCityId('hcm');
            try {
              localStorage.setItem(WEATHER_CITY_KEY, 'hcm');
            } catch {
              // ignore
            }
            const fallback = CITY_PRESETS[0];
            void fetchWeather({
              cityId: fallback.id,
              lat: fallback.lat,
              lon: fallback.lon,
              labelVi: fallback.labelVi,
              labelEn: fallback.labelEn,
              force,
            });
          },
          { timeout: 6000, maximumAge: 10 * 60 * 1000 }
        );
        return;
      }
      const preset = CITY_PRESETS.find((c) => c.id === cityId) ?? CITY_PRESETS[0];
      void fetchWeather({
        cityId: preset.id,
        lat: preset.lat,
        lon: preset.lon,
        labelVi: preset.labelVi,
        labelEn: preset.labelEn,
        force,
      });
    },
    [fetchWeather]
  );

  useEffect(() => {
    loadByCityId(selectedCityId, false);
    const refreshTimer = window.setInterval(() => loadByCityId(selectedCityId, false), CACHE_TTL_MS);
    return () => window.clearInterval(refreshTimer);
  }, [selectedCityId, loadByCityId]);

  const selectCity = useCallback(
    (cityId: string) => {
      setSelectedCityId(cityId);
      try {
        localStorage.setItem(WEATHER_CITY_KEY, cityId);
      } catch {
        // ignore
      }
      loadByCityId(cityId, true);
    },
    [loadByCityId]
  );

  const setFxOverride = useCallback((override: WeatherFxOverride) => {
    setFxOverrideState(override);
    try {
      localStorage.setItem(WEATHER_OVERRIDE_KEY, override);
    } catch {
      // ignore
    }
  }, []);

  const setFxEnabled = useCallback((enabled: boolean) => {
    setFxEnabledState(enabled);
    try {
      localStorage.setItem(WEATHER_FX_ENABLED_KEY, enabled ? '1' : '0');
    } catch {
      // ignore
    }
  }, []);

  const refreshWeather = useCallback(() => {
    loadByCityId(selectedCityId, true);
  }, [loadByCityId, selectedCityId]);

  const liveCondition = useMemo<WeatherCondition>(() => {
    if (!weather) {
      const hour = new Date().getHours();
      return hour >= 6 && hour < 18 ? 'clear_day' : 'clear_night';
    }
    return mapWmoToCondition(weather.weatherCode, weather.isDay);
  }, [weather]);

  const activeCondition: WeatherCondition = fxOverride === 'live' ? liveCondition : fxOverride;

  const cityLabel = useCallback(
    (lang: 'vi' | 'en') => {
      if (selectedCityId === 'geo') return lang === 'vi' ? 'Vị trí hiện tại' : 'Current location';
      const preset = CITY_PRESETS.find((c) => c.id === selectedCityId);
      if (preset) return lang === 'vi' ? preset.labelVi : preset.labelEn;
      return 'TP.HCM';
    },
    [selectedCityId]
  );

  const value = useMemo<WeatherContextValue>(
    () => ({
      selectedCityId,
      selectCity,
      weather,
      loading,
      refreshWeather,
      liveCondition,
      activeCondition,
      fxOverride,
      setFxOverride,
      fxEnabled,
      setFxEnabled,
      cityLabel,
    }),
    [
      selectedCityId,
      selectCity,
      weather,
      loading,
      refreshWeather,
      liveCondition,
      activeCondition,
      fxOverride,
      setFxOverride,
      fxEnabled,
      setFxEnabled,
      cityLabel,
    ]
  );

  return <WeatherContext.Provider value={value}>{children}</WeatherContext.Provider>;
};

export function useWeather(): WeatherContextValue {
  const ctx = useContext(WeatherContext);
  if (!ctx) throw new Error('useWeather must be used inside WeatherProvider');
  return ctx;
}
