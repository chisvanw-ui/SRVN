import React from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type HTMLMotionProps,
  type Transition,
} from 'framer-motion';

/** Curated spring & easing curves tuned for responsive, high-craft ERP motion */
export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;

export const MOTION_SPRING: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 40,
  mass: 0.55,
};

export const MOTION_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 600,
  damping: 42,
  mass: 0.45,
};

export const MOTION_TACTILE: Transition = {
  type: 'spring',
  stiffness: 560,
  damping: 30,
  mass: 0.5,
};

export const MOTION_SOFT: Transition = {
  duration: 0.2,
  ease: MOTION_EASE,
};

export const VIEW_VARIANTS = {
  initial: { opacity: 0.01, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0 },
};

export const POPOVER_VARIANTS = {
  initial: { opacity: 0, y: 5, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 3, scale: 0.98 },
};

export const STAGGER_CONTAINER = {
  hidden: { opacity: 0.01 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.02,
      delayChildren: 0.01,
    },
  },
};

export const STAGGER_ITEM = {
  hidden: { opacity: 0.01, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.18,
      ease: MOTION_EASE,
    },
  },
};

/** Full-module route wrapper — instant enter-only GPU transition (no blank screen flash) */
export const AnimatedScreen: React.FC<{
  screenKey: string;
  children: React.ReactNode;
  className?: string;
}> = ({ screenKey, children, className = '' }) => (
  <motion.div
    key={screenKey}
    initial={{ opacity: 0.01, y: 6 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.16, ease: MOTION_EASE }}
    style={{ willChange: 'transform, opacity' }}
    className={className}
  >
    {children}
  </motion.div>
);

/** Subtle animated wrapper for tab contents inside any module */
export const AnimatedTabPanel: React.FC<{
  tabKey: string;
  children: React.ReactNode;
  className?: string;
}> = ({ tabKey, children, className = '' }) => (
  <motion.div
    key={tabKey}
    initial={{ opacity: 0.01, y: 5 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.15, ease: MOTION_EASE }}
    className={className}
  >
    {children}
  </motion.div>
);

/** Choreographed grid/list cascade for KPI cards, workspace hubs, and cards */
export const StaggerGrid: React.FC<HTMLMotionProps<'div'>> = ({
  children,
  className = '',
  ...props
}) => (
  <motion.div
    variants={STAGGER_CONTAINER}
    initial="hidden"
    animate="visible"
    className={className}
    {...props}
  >
    {children}
  </motion.div>
);

export const StaggerItem: React.FC<HTMLMotionProps<'div'>> = ({
  children,
  className = '',
  ...props
}) => (
  <motion.div variants={STAGGER_ITEM} className={className} {...props}>
    {children}
  </motion.div>
);

/** Feeds cursor coordinates to the .sr-spot edge-light gradient in src/index.css */
export function handleSpotlight(e: React.PointerEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
}

/** Soft 3D perspective tilt + moving light glare for interactive KPI cards (mouse only). */
export function useTilt(max = 2.5) {
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const sx = useSpring(px, { stiffness: 260, damping: 28 });
  const sy = useSpring(py, { stiffness: 260, damping: 28 });
  const rotateY = useTransform(sx, [0, 1], [-max, max]);
  const rotateX = useTransform(sy, [0, 1], [max, -max]);
  const glare = useTransform(
    [sx, sy],
    ([x, y]: number[]) =>
      `radial-gradient(240px circle at ${x * 100}% ${y * 100}%, rgba(96,165,250,0.12), transparent 56%)`
  );

  const bind = {
    style: { rotateX, rotateY, transformPerspective: 900 },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== 'mouse') return;
      const r = e.currentTarget.getBoundingClientRect();
      px.set((e.clientX - r.left) / r.width);
      py.set((e.clientY - r.top) / r.height);
      handleSpotlight(e);
    },
    onPointerLeave: () => {
      px.set(0.5);
      py.set(0.5);
    },
  };

  return { bind, glare };
}

/** Odometer-style vertical rolling transition when counts or badges update */
export const RollingNumber: React.FC<{
  value: number | string;
  className?: string;
}> = ({ value, className = '' }) => (
  <span className={`relative inline-flex overflow-hidden tabular-nums ${className}`}>
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={String(value)}
        initial={{ y: '100%', opacity: 0.4 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '-100%', opacity: 0.4 }}
        transition={{ duration: 0.34, ease: MOTION_EASE }}
      >
        {value}
      </motion.span>
    </AnimatePresence>
  </span>
);

/** Ultra-slim non-blocking progress hairline indicating background optimistic sync */
export const SyncPulseBar: React.FC<{ active: boolean }> = ({ active }) => (
  <div
    className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden transition-opacity duration-200 ${
      active ? 'opacity-100' : 'opacity-0'
    }`}
    aria-hidden="true"
  >
    <div className="h-full w-full bg-[#2563EB]/15 dark:bg-[#60A5FA]/15 relative overflow-hidden">
      <div className="sunrise-sync-shimmer absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-[#2563EB] to-[#3B82F6] dark:via-[#60A5FA] dark:to-[#93C5FD]" />
    </div>
  </div>
);

/** Clean geometry-matched shimmer placeholder for async lookups & tables */
export const SkeletonShimmer: React.FC<{ className?: string }> = ({ className = 'h-4 w-full rounded-lg' }) => (
  <div className={`sr-skeleton ${className}`} aria-hidden="true" />
);

/** Subtle animated maritime lane connector (POL -> POD) */
export const RouteLineMotion: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 120 16"
    fill="none"
    aria-hidden="true"
    className={`w-full h-4 text-[#2563EB] dark:text-[#60A5FA] ${className}`}
  >
    <circle cx="5" cy="8" r="3" fill="currentColor" opacity="0.85" />
    <path
      d="M11 8H109"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeDasharray="4 4"
      className="sr-route-dash"
      opacity="0.7"
    />
    <path
      d="M108 4.5L114 8L108 11.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
