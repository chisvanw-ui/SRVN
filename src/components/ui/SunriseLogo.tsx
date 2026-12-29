import React, { useState } from 'react';

interface SunriseLogoProps {
  variant?: 'full' | 'mark';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const SUNRISE_VIETNAM_LOGO_PATH = '/assets/aistudio/Add_a_Heading_-_1_a08f5e16.png';

/**
 * Exact bounding-box proportions measured from Add_a_Heading_-_1_a08f5e16.png (1920x1080):
 * - Full lockup: x=478..1419 (942px, center 49.40%), y=375..691 (317px, center 49.35%), aspect ~2.97:1
 * - Sun-wave mark: x=478..778 (301px, center 32.71%), y=375..691 (317px, center 49.35%), aspect ~0.95:1
 */
const FULL_SIZE_CLASSES = {
  sm: 'w-[122px] h-10 rounded-xl',
  md: 'w-[152px] h-12 rounded-xl',
  lg: 'w-[188px] h-[60px] rounded-2xl',
} as const;

const MARK_SIZE_CLASSES = {
  sm: 'w-9 h-9 rounded-xl',
  md: 'w-10 h-10 rounded-xl',
  lg: 'w-12 h-12 rounded-2xl',
} as const;

export const SunriseLogo: React.FC<SunriseLogoProps> = ({
  variant = 'full',
  size = 'sm',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <div
        className={`inline-flex items-center justify-center gap-2 bg-white border border-slate-200/90 dark:border-white/20 px-2.5 shadow-xs ${
          variant === 'mark' ? MARK_SIZE_CLASSES[size] : FULL_SIZE_CLASSES[size]
        } ${className}`}
      >
        <svg viewBox="0 0 36 36" className="w-5 h-5 shrink-0" aria-hidden="true">
          <path d="M18 4a14 14 0 1 0 9 24.7A11 11 0 1 1 18 4Z" fill="#0284c7" />
          <path d="M13 18c4 0 8-3 10-7 2 5 0 11-5 12-2.2.4-3.8-.8-5-5Z" fill="#f97316" />
          <path d="M10 21c5 3 11 3 16-2-2 6-9 8-14 5-1-.6-1.6-1.7-2-3Z" fill="#fb923c" />
        </svg>
        {variant === 'full' && (
          <div className="leading-none text-left">
            <p className="font-display font-extrabold text-[11px] tracking-tight text-sky-600">SUNRISE</p>
            <p className="font-display font-extrabold text-[11px] tracking-tight text-orange-500">VIETNAM</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden bg-white border border-slate-200/90 dark:border-white/20 shadow-xs shrink-0 ${
        variant === 'mark' ? MARK_SIZE_CLASSES[size] : FULL_SIZE_CLASSES[size]
      } ${className}`}
    >
      <img
        src={SUNRISE_VIETNAM_LOGO_PATH}
        alt="Sunrise Vietnam"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`max-w-none w-auto absolute left-1/2 top-1/2 -translate-y-[49.35%] select-none pointer-events-none ${
          variant === 'mark'
            ? 'h-[272%] -translate-x-[32.71%]'
            : 'h-[280%] -translate-x-[49.40%]'
        }`}
      />
    </div>
  );
};
