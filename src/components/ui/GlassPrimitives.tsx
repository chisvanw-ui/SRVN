import React, { useId } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ShieldAlert, ArrowLeft, Inbox } from 'lucide-react';
import { handleSpotlight, MOTION_EASE, MOTION_SPRING, MOTION_TACTILE } from './MotionPrimitives';

export const GlassCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  spotlight?: boolean;
}> = ({ children, className = '', padding = 'md', spotlight = true }) => {
  const padMap = {
    none: '',
    sm: 'p-3 sm:p-4',
    md: 'p-3.5 sm:p-5',
    lg: 'p-4 sm:p-6',
  };
  return (
    <div
      onPointerMove={spotlight ? handleSpotlight : undefined}
      className={`glass-panel ${spotlight ? 'sr-spot' : ''} rounded-[20px] ${padMap[padding]} ${className}`}
    >
      {children}
    </div>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col gap-2.5 sm:gap-3 sm:flex-row sm:items-end sm:justify-between mb-3.5 sm:mb-6">
    <div className="min-w-0">
      <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-snug">
        {title}
      </h1>
      {subtitle && (
        <p className="mt-0.5 sm:mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          {subtitle}
        </p>
      )}
    </div>
    {actions && (
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {actions}
      </div>
    )}
  </div>
);

/**
 * Clean unboxed semantic status indicator (zero-pill discipline: text + subtle tone, no capsule border clutter).
 */
export const StatusText: React.FC<{
  label: string;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent';
}> = ({ label, tone }) => {
  const styles = {
    neutral: 'text-slate-600 dark:text-slate-400',
    info: 'text-blue-700 dark:text-blue-400',
    success: 'text-emerald-700 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    danger: 'text-rose-700 dark:text-rose-400',
    accent: 'text-violet-700 dark:text-violet-400',
  };
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${styles[tone]}`}>
      {label}
    </span>
  );
};

export const PrimaryButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { size?: 'sm' | 'md' }
> = ({ className = '', size = 'md', children, disabled, ...props }) => (
  <motion.button
    whileHover={disabled ? undefined : { y: -1, scale: 1.01 }}
    whileTap={disabled ? undefined : { scale: 0.96, y: 0 }}
    transition={MOTION_TACTILE}
    disabled={disabled}
    {...(props as any)}
    className={`group sr-btn-sheen inline-flex items-center justify-center gap-2 rounded-2xl sm:rounded-xl font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#2563EB] dark:hover:bg-[#3B82F6] shadow-[0_6px_16px_-8px_rgba(37,99,235,0.55)] hover:shadow-[0_10px_22px_-8px_rgba(37,99,235,0.62)] disabled:opacity-45 disabled:pointer-events-none transition-[background-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] dark:focus-visible:ring-[#60A5FA] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#09090B] whitespace-nowrap shrink-0 cursor-pointer touch-manipulation [&_svg]:transition-transform [&_svg]:duration-150 group-hover:[&_svg]:scale-105 ${
      size === 'sm' ? 'px-3.5 py-2 text-xs min-h-[44px] sm:min-h-[36px]' : 'px-4 py-2.5 text-sm min-h-[46px] sm:min-h-[40px]'
    } ${className}`}
  >
    <span className="relative z-10 inline-flex items-center justify-center gap-2">{children}</span>
  </motion.button>
);

export const SecondaryButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { size?: 'sm' | 'md' }
> = ({ className = '', size = 'md', children, disabled, onPointerMove, ...props }) => (
  <motion.button
    whileHover={disabled ? undefined : { y: -1, scale: 1.008 }}
    whileTap={disabled ? undefined : { scale: 0.965, y: 0 }}
    transition={MOTION_TACTILE}
    disabled={disabled}
    onPointerMove={(e: React.PointerEvent<HTMLButtonElement>) => {
      if (!disabled) handleSpotlight(e);
      onPointerMove?.(e);
    }}
    {...(props as any)}
    className={`group sr-spot inline-flex items-center justify-center gap-2 rounded-2xl sm:rounded-xl font-medium text-slate-900 dark:text-slate-100 bg-white dark:bg-[#191B22] border border-slate-200/90 dark:border-white/[0.1] hover:bg-slate-50 dark:hover:bg-[#22252E] hover:border-[#2563EB]/45 dark:hover:border-[#60A5FA]/40 disabled:opacity-45 disabled:pointer-events-none transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/45 dark:focus-visible:ring-[#60A5FA]/45 whitespace-nowrap shrink-0 cursor-pointer touch-manipulation [&_svg]:transition-transform [&_svg]:duration-150 hover:[&_svg]:scale-105 ${
      size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[44px] sm:min-h-[36px]' : 'px-4 py-2 text-sm min-h-[46px] sm:min-h-[40px]'
    } ${className}`}
  >
    <span className="relative z-10 inline-flex items-center justify-center gap-2">{children}</span>
  </motion.button>
);

export const DangerButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { size?: 'sm' | 'md' }
> = ({ className = '', size = 'md', children, disabled, ...props }) => (
  <motion.button
    whileHover={disabled ? undefined : { y: -1.5, scale: 1.01 }}
    whileTap={disabled ? undefined : { scale: 0.955, y: 0 }}
    transition={MOTION_TACTILE}
    disabled={disabled}
    {...(props as any)}
    className={`group inline-flex items-center justify-center gap-2 rounded-2xl sm:rounded-xl font-medium text-rose-700 dark:text-rose-300 bg-rose-50/85 dark:bg-rose-950/55 border border-rose-200 dark:border-rose-800/70 hover:bg-rose-100 dark:hover:bg-rose-900/60 hover:shadow-[0_8px_18px_-12px_rgba(225,29,72,0.45)] disabled:opacity-45 disabled:pointer-events-none transition-[background-color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 whitespace-nowrap shrink-0 cursor-pointer touch-manipulation [&_svg]:transition-transform [&_svg]:duration-200 hover:[&_svg]:scale-110 ${
      size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[44px] sm:min-h-[36px]' : 'px-4 py-2 text-sm min-h-[46px] sm:min-h-[40px]'
    } ${className}`}
  >
    {children}
  </motion.button>
);

export const SegmentedTabs: React.FC<{
  tabs: { id: string; label: string; count?: number }[];
  activeId: string;
  onChange: (id: string) => void;
}> = ({ tabs, activeId, onChange }) => {
  const layoutGroupId = useId();
  return (
    <div className="inline-flex items-center gap-1 p-1 rounded-2xl sm:rounded-xl bg-slate-200/75 dark:bg-white/[0.06] border border-slate-200/70 dark:border-white/[0.07] overflow-x-auto max-w-full touch-scroll no-scrollbar">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <motion.button
            key={tab.id}
            type="button"
            whileTap={{ scale: 0.95 }}
            transition={MOTION_TACTILE}
            onClick={() => onChange(tab.id)}
            className={`relative px-3.5 py-1.5 rounded-xl sm:rounded-lg text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] sm:min-h-[34px] touch-manipulation ${
              active
                ? 'text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            {active && (
              <motion.span
                layoutId={`segmented-pill-${layoutGroupId}`}
                transition={MOTION_SPRING}
                className="absolute inset-0 rounded-xl sm:rounded-lg bg-white dark:bg-[#09090B] ring-1 ring-slate-900/5 dark:ring-[#60A5FA]/30 shadow-xs"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 inline-flex items-center">
              {tab.label}
              {typeof tab.count === 'number' && (
                <span className="ml-1.5 font-mono text-[11px] opacity-70 tabular-nums">{tab.count}</span>
              )}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
};

export const PermissionDeniedView: React.FC<{
  title: string;
  description: string;
  roleLabel: string;
  backLabel: string;
  onBack: () => void;
}> = ({ title, description, roleLabel, backLabel, onBack }) => (
  <motion.div
    initial={{ opacity: 0, scale: 0.97, y: 8 }}
    animate={{ opacity: 1, scale: 1, y: 0 }}
    transition={{ duration: 0.22, ease: MOTION_EASE }}
  >
    <GlassCard className="max-w-xl mx-auto my-12 text-center" padding="lg">
      <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto mb-4">
        <ShieldAlert className="w-6 h-6" />
      </div>
      <h2 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h2>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{description}</p>
      <p className="mt-3 text-xs font-mono text-slate-500 dark:text-slate-400">
        Active Role: {roleLabel}
      </p>
      <div className="mt-6">
        <PrimaryButton onClick={onBack}>
          <ArrowLeft className="w-4 h-4" />
          {backLabel}
        </PrimaryButton>
      </div>
    </GlassCard>
  </motion.div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <motion.div
    initial={{ opacity: 0, y: 6 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.2, ease: MOTION_EASE }}
    className="py-12 px-6 text-center"
  >
    <Inbox className="w-8 h-8 text-slate-400 mx-auto mb-3" />
    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</p>
    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </motion.div>
);

export const ModalDialog: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}> = ({ open, title, subtitle, onClose, children, maxWidthClass = 'max-w-2xl' }) => (
  <AnimatePresence>
    {open && (
      <motion.div
        key="modal-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16, ease: MOTION_EASE }}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={onClose}
      >
        <motion.div
          key="modal-surface"
          initial={{ opacity: 0, y: 24, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.97 }}
          transition={MOTION_SPRING}
          className={`glass-panel-solid w-full ${maxWidthClass} rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden sm:my-auto pb-safe sm:pb-0`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sm:hidden w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 mb-1" aria-hidden="true" />
          <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200/80 dark:border-slate-800">
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">{title}</h3>
              {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
            </div>
            <motion.button
              type="button"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.92 }}
              transition={MOTION_TACTILE}
              onClick={onClose}
              className="min-h-[36px] min-w-[44px] px-2.5 py-1 text-xs font-semibold rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 touch-manipulation transition-colors"
            >
              Esc
            </motion.button>
          </div>
          <div className="p-4 sm:p-6 max-h-[82dvh] sm:max-h-[80vh] overflow-y-auto touch-scroll">{children}</div>
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);

export const UserAvatar: React.FC<{
  name: string;
  avatarUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ name, avatarUrl, size = 'md' }) => {
  const [imgError, setImgError] = React.useState(false);
  const sizeClass =
    size === 'sm' ? 'w-8 h-8 text-xs' : size === 'lg' ? 'w-14 h-14 text-base' : 'w-9 h-9 text-xs';
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((n) => n[0]?.toUpperCase())
    .join('');

  if (avatarUrl && !imgError) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-xl object-cover shrink-0 border border-slate-200/80 dark:border-slate-700`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} rounded-xl shrink-0 bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white font-semibold flex items-center justify-center`}
      aria-label={name}
    >
      {initials || 'SR'}
    </div>
  );
};
