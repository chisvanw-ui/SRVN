import defaultHeroImg from '../assets/images/default_maritime_hero_1798031090395.jpg';
import springPortImg from '../assets/images/season_spring_port_1798031085994.jpg';
import summerPortImg from '../assets/images/season_summer_port_1798031089986.jpg';
import autumnPortImg from '../assets/images/season_autumn_port_1798031089311.jpg';
import winterPortImg from '../assets/images/season_winter_port_1798031090616.jpg';
import type { ResolvedSeason } from './types';

export interface SeasonVisualMeta {
  id: ResolvedSeason;
  imageUrl: string;
  titleVi: string;
  titleEn: string;
  taglineVi: string;
  taglineEn: string;
  accentHex: string;
  accentClass: string;
  accentBgClass: string;
  scrimGradient: string;
  fallbackGradient: string;
  badgeTextClass: string;
}

export const SEASON_VISUALS: Record<ResolvedSeason, SeasonVisualMeta> = {
  default: {
    id: 'default',
    imageUrl: defaultHeroImg,
    titleVi: 'Hàng Hải Hiện Đại',
    titleEn: 'Modern Maritime',
    taglineVi: 'Không gian điều hành tinh gọn · Dữ liệu thời gian thực',
    taglineEn: 'Calm operational clarity · Real-time logistics',
    accentHex: '#0EA5E9',
    accentClass: 'text-sky-600 dark:text-sky-400',
    accentBgClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
    scrimGradient: 'from-[#0B1117]/88 via-[#0F1722]/52 to-[#0F1722]/12',
    fallbackGradient: 'from-slate-800 via-slate-700 to-sky-900',
    badgeTextClass: 'text-sky-200',
  },
  spring: {
    id: 'spring',
    imageUrl: springPortImg,
    titleVi: 'Mùa Xuân · Bình Minh Hoa Đào',
    titleEn: 'Spring · Blossom Sunrise',
    taglineVi: 'Sắc đào hồng dịu nhẹ · Khởi đầu hành trình mới',
    taglineEn: 'Soft apricot & cherry blossoms · Fresh voyages ahead',
    accentHex: '#E11D48',
    accentClass: 'text-rose-600 dark:text-rose-400',
    accentBgClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
    scrimGradient: 'from-[#2A0E17]/88 via-[#3B1822]/46 to-transparent',
    fallbackGradient: 'from-rose-950 via-rose-800 to-amber-600',
    badgeTextClass: 'text-rose-200',
  },
  summer: {
    id: 'summer',
    imageUrl: summerPortImg,
    titleVi: 'Mùa Hè · Nắng Biển Rực Rỡ',
    titleEn: 'Summer · Coastal Radiance',
    taglineVi: 'Biển xanh ngọc bích · Năng lượng vận tải cao điểm',
    taglineEn: 'Turquoise horizons · Peak coastal sunshine',
    accentHex: '#0284C7',
    accentClass: 'text-cyan-600 dark:text-cyan-400',
    accentBgClass: 'bg-cyan-500/12 text-cyan-800 dark:text-cyan-300',
    scrimGradient: 'from-[#062230]/86 via-[#083B52]/42 to-transparent',
    fallbackGradient: 'from-sky-950 via-cyan-800 to-amber-500',
    badgeTextClass: 'text-amber-200',
  },
  autumn: {
    id: 'autumn',
    imageUrl: autumnPortImg,
    titleVi: 'Mùa Thu · Hoàng Hôn Mưa Cảng',
    titleEn: 'Autumn · Twilight Harbor Rain',
    taglineVi: 'Ánh đèn cảng ấm áp · Mưa dịu và lá vàng bay',
    taglineEn: 'Amber dock reflections · Soft rain & drifting leaves',
    accentHex: '#D97706',
    accentClass: 'text-amber-600 dark:text-amber-400',
    accentBgClass: 'bg-amber-500/14 text-amber-800 dark:text-amber-300',
    scrimGradient: 'from-[#0D1622]/90 via-[#172332]/50 to-transparent',
    fallbackGradient: 'from-slate-950 via-slate-800 to-amber-700',
    badgeTextClass: 'text-amber-200',
  },
  winter: {
    id: 'winter',
    imageUrl: winterPortImg,
    titleVi: 'Mùa Đông · Sương Sớm Tuyết Phủ',
    titleEn: 'Winter · Frosted Harbor Dawn',
    taglineVi: 'Không khí se lạnh · Băng tinh khiết và hải đăng ấm',
    taglineEn: 'Crisp icy mist · Delicate snowfall & warm beacons',
    accentHex: '#3B82F6',
    accentClass: 'text-blue-600 dark:text-sky-300',
    accentBgClass: 'bg-blue-500/12 text-blue-700 dark:text-sky-200',
    scrimGradient: 'from-[#0B1726]/86 via-[#152840]/42 to-transparent',
    fallbackGradient: 'from-slate-900 via-blue-900 to-slate-600',
    badgeTextClass: 'text-sky-200',
  },
};
