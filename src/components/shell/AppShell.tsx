import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Search,
  Bell,
  Sun,
  Moon,
  Contrast,
  Menu,
  X,
  Command,
  LogOut,
  ChevronRight,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
  Info,
  BellOff,
  HelpCircle,
  Megaphone,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Download,
  Lock,
  FileSpreadsheet,
  Ship,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { canUserAccessThread } from '../../domain/connectEngine';
import { getDict } from '../../domain/i18n';
import { canAccessModule, ROLE_LABELS } from '../../domain/rbac';
import { calculateQuotationOptionFinancials } from '../../domain/logisticsEngine';
import {
  findHubByModule,
  getHubModuleMeta,
  HOME_MODULE,
  SETTINGS_HUB,
  WORKSPACE_HUBS,
} from '../../domain/navigationHubs';
import type { ModuleId } from '../../domain/types';
import { ModalDialog, PrimaryButton, SecondaryButton, UserAvatar } from '../ui/GlassPrimitives';
import { MOTION_EASE, MOTION_SPRING, MOTION_TACTILE, POPOVER_VARIANTS, RollingNumber, SyncPulseBar } from '../ui/MotionPrimitives';
import { SunriseLogo } from '../ui/SunriseLogo';
import { WorkspaceChatPanel } from '../chat/WorkspaceChatPanel';
import { QuickOpsRailPanel } from './QuickOpsRailPanel';
import { SailingSchedulePanel } from '../pricing/SailingSchedulePanel';
import { TrackingHubPanel, type TrackingMode } from '../tracking/TrackingHubPanel';
import { SeasonalEffects, SeasonalHeaderTrim } from './SeasonalEffects';
import { SeasonSwitcher } from './SeasonSwitcher';
import { HeaderStatusWidget } from './HeaderStatusWidget';
import { HubSubNav } from './HubSubNav';
import { ModuleGuideBanner } from './ModuleGuideBanner';
import { GuidedTourModal } from './GuidedTourModal';
import { ImportantNoticePopup, useImportantNotices } from './ImportantNoticePopup';
import { AppInstallerModal } from './AppInstallerModal';
import { IncomingCustomerRequestPopup } from '../crm/CustomerRequestInbox';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWA';
import { useFirebaseAuth } from '../../store/FirebaseAuthContext';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    state,
    currentUser,
    activeModule,
    setActiveModule,
    lang,
    setLang,
    theme,
    setTheme,
    season,
    setSeason,
    highContrast,
    setHighContrast,
    reducedMotion,
    setReducedMotion,
    setDisplayCurrency,
    signOut,
    notificationPrefs,
    updateNotificationPrefs,
    markAllNotificationsRead,
    toasts,
    dismissToast,
    syncPendingCount,
    cloudSyncIssue,
    crm,
  } = useOs();
  const { signOutCloud, firebaseUser } = useFirebaseAuth();

  const dict = getDict(lang);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  // Default closed so the main workspace feels wide, calm, and uncluttered on laptops & desktops
  const [chatDockedOpen, setChatDockedOpen] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [installerModalOpen, setInstallerModalOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [noticesModalOpen, setNoticesModalOpen] = useState(false);
  const [completedGuideSteps, setCompletedGuideSteps] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('sunrise_os_guide_progress_v1');
      if (raw) return JSON.parse(raw) as string[];
    } catch {
      // ignore
    }
    return [];
  });

  const importantNotices = useImportantNotices();

  const toggleGuideStep = (stepId: string) => {
    setCompletedGuideSteps((prev) => {
      const next = prev.includes(stepId) ? prev.filter((id) => id !== stepId) : [...prev, stepId];
      try {
        window.localStorage.setItem('sunrise_os_guide_progress_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const resetGuideSteps = (stepIds: string[]) => {
    setCompletedGuideSteps((prev) => {
      const next = prev.filter((id) => !stepIds.includes(id));
      try {
        window.localStorage.setItem('sunrise_os_guide_progress_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const isOnline = useOnlineStatus();
  const { isInstalled } = usePWAInstall();
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [trackingModalMode, setTrackingModalMode] = useState<TrackingMode | null>(null);

  const unreadNotifs = state.notifications.filter((n) => !n.read).length;
  const totalUnreadBell = unreadNotifs + importantNotices.unacknowledgedNotices.length;
  const unreadChatCount = useMemo(() => {
    const threads = state.chatThreads || [];
    return state.chatMessages.filter((m) => {
      if (m.senderId === currentUser.id || m.deletedAt) return false;
      if (m.channel.startsWith('dm:')) {
        if (!m.channel.split(':').includes(currentUser.id)) return false;
      } else {
        const th = threads.find((t) => t.id === m.channel);
        if (th && !canUserAccessThread(currentUser, th)) return false;
      }
      const readAt = state.chatReadAt?.[m.channel] || '';
      return !readAt || m.timestamp > readAt;
    }).length;
  }, [currentUser, state.chatMessages, state.chatReadAt, state.chatThreads]);
  const marginWatchQuotes = useMemo(
    () =>
      state.quotations.filter((q) => {
        if (['LOST', 'REJECTED'].includes(q.status)) return false;
        const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
        return calculateQuotationOptionFinancials(opt, q, state.company).marginWatchFlagged;
      }).length,
    [state.company, state.quotations]
  );
  const unapprovedProfits = state.shipments.filter((s) => !s.profitApproved).length;

  const toggleWorkspaceChat = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches) {
      setChatDockedOpen((v) => !v);
    } else {
      setMobileChatOpen((v) => !v);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, [activeModule]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, [activeModule]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleWorkspaceChat();
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
        setNotifOpen(false);
        setMobileChatOpen(false);
        setProfileOpen(false);
        setMobileNavOpen(false);
        setGuideModalOpen(false);
        setNoticesModalOpen(false);
        setScheduleModalOpen(false);
        setTrackingModalMode(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeHub = useMemo(() => findHubByModule(activeModule), [activeModule]);

  const moduleBadges: Partial<Record<ModuleId, number>> = useMemo(
    () => ({
      quotations: marginWatchQuotes || undefined,
      finance: unapprovedProfits || undefined,
      connect: unreadChatCount || undefined,
    }),
    [marginWatchQuotes, unapprovedProfits, unreadChatCount]
  );

  const allNavModules = useMemo(
    () => [HOME_MODULE, ...WORKSPACE_HUBS.flatMap((h) => h.modules), ...SETTINGS_HUB.modules],
    []
  );

  // Global search results across modules and entities
  const searchResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const results: { id: string; category: string; title: string; subtitle: string; targetModule: ModuleId }[] = [];

    for (const item of allNavModules) {
      const title = item.label[lang];
      const hubParent = findHubByModule(item.id);
      if (
        !q ||
        title.toLowerCase().includes(q) ||
        item.desc[lang].toLowerCase().includes(q) ||
        item.id.includes(q) ||
        (hubParent && hubParent.title[lang].toLowerCase().includes(q))
      ) {
        results.push({
          id: `mod-${item.id}`,
          category: hubParent ? hubParent.title[lang] : HOME_MODULE.label[lang],
          title,
          subtitle: item.desc[lang],
          targetModule: item.id,
        });
      }
    }

    if (q.length >= 1) {
      state.customers
        .filter((c) => c.companyName.toLowerCase().includes(q) || c.code.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((c) =>
          results.push({
            id: c.id,
            category: 'CRM',
            title: `${c.code} · ${c.companyName}`,
            subtitle: `${c.segment} · ${c.city}`,
            targetModule: 'crm',
          })
        );
      state.quotations
        .filter((qt) => qt.quoteNo.toLowerCase().includes(q) || qt.customerName.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((qt) =>
          results.push({
            id: qt.id,
            category: lang === 'vi' ? 'Báo giá' : 'Quotation',
            title: `${qt.quoteNo} v${qt.version} · ${qt.customerName}`,
            subtitle: `${qt.status} · ${qt.mode}`,
            targetModule: 'quotations',
          })
        );
      state.shipments
        .filter(
          (s) =>
            s.jobNo.toLowerCase().includes(q) ||
            s.bookingNo.toLowerCase().includes(q) ||
            s.customerName.toLowerCase().includes(q) ||
            s.mblOrMawb.toLowerCase().includes(q)
        )
        .slice(0, 4)
        .forEach((s) =>
          results.push({
            id: s.id,
            category: 'Shipment',
            title: `${s.jobNo} · ${s.pol} → ${s.pod}`,
            subtitle: `${s.customerName} · ${s.carrierName}`,
            targetModule: 'shipments',
          })
        );
      state.invoices
        .filter((i) => i.invoiceNo.toLowerCase().includes(q) || i.counterpartyName.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((i) =>
          results.push({
            id: i.id,
            category: 'Finance',
            title: `${i.invoiceNo} · ${i.counterpartyName}`,
            subtitle: `${i.type} · $${i.amountUsd.toLocaleString()} · ${i.status}`,
            targetModule: 'finance',
          })
        );
    }

    return results.slice(0, 12);
  }, [allNavModules, cmdQuery, lang, state.customers, state.invoices, state.quotations, state.shipments]);

  const renderSidebarContent = (collapsed: boolean, onAfterSelect?: () => void) => {
    const HomeIcon = HOME_MODULE.icon;
    const isHomeActive = activeModule === 'dashboard';
    return (
      <div className="flex flex-col h-full select-none">
        {/* Brand Header */}
        <div
          className={`h-14 shrink-0 border-b border-[#E5E7EB]/85 dark:border-white/[0.06] flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setActiveModule('dashboard');
              onAfterSelect?.();
            }}
            className="flex items-center gap-2 min-w-0 cursor-pointer whitespace-nowrap overflow-hidden"
            aria-label="Sunrise Vietnam"
            title={collapsed ? 'Sunrise Vietnam' : undefined}
          >
            <SunriseLogo variant={collapsed ? 'mark' : 'full'} size="sm" />
          </button>
          {!collapsed && !onAfterSelect && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label={lang === 'vi' ? 'Thu gọn thanh bên' : 'Collapse sidebar'}
              title={lang === 'vi' ? 'Thu gọn' : 'Collapse'}
              className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111315] dark:text-zinc-400 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition cursor-pointer shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
          {onAfterSelect && (
            <button
              type="button"
              onClick={onAfterSelect}
              aria-label={lang === 'vi' ? 'Đóng menu' : 'Close menu'}
              className="p-1.5 rounded-lg text-[#6B7280] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Navigation */}
        <nav
          aria-label={lang === 'vi' ? 'Điều hướng chính' : 'Primary navigation'}
          className="flex-1 overflow-y-auto overflow-x-visible px-2.5 py-3 space-y-4 no-scrollbar"
        >
          {collapsed && !onAfterSelect && (
            <div className="relative group flex justify-center">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                aria-label={lang === 'vi' ? 'Mở rộng thanh bên' : 'Expand sidebar'}
                className="w-9 h-9 rounded-[10px] border border-[#E5E7EB] dark:border-white/10 bg-white/70 dark:bg-white/[0.04] flex items-center justify-center text-[#374151] dark:text-zinc-300 hover:bg-white dark:hover:bg-white/[0.1] transition cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#111315] text-white text-[12px] font-medium whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.35)] border border-white/10">
                {lang === 'vi' ? 'Mở rộng thanh bên' : 'Expand sidebar'}
              </span>
            </div>
          )}

          {/* Home */}
          <div className="relative group">
            <button
              type="button"
              onClick={() => {
                setActiveModule('dashboard');
                onAfterSelect?.();
              }}
              className={`w-full flex items-center gap-2.5 rounded-[10px] h-9 px-2.5 text-[12.5px] font-semibold transition cursor-pointer whitespace-nowrap overflow-hidden ${
                collapsed ? 'justify-center px-0' : ''
              } ${
                isHomeActive
                  ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315] shadow-xs'
                  : 'text-[#374151] dark:text-zinc-300 hover:bg-black/[0.045] dark:hover:bg-white/[0.07]'
              }`}
            >
              <HomeIcon className="w-4 h-4 shrink-0" />
              {!collapsed && <span className="sr-sb-label truncate">{HOME_MODULE.label[lang]}</span>}
            </button>
            {collapsed && !onAfterSelect && (
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#111315] text-white text-[12px] font-medium whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.35)] border border-white/10">
                {HOME_MODULE.label[lang]}
              </span>
            )}
          </div>

          {/* Primary Workspace Hubs (Original Sunrise Layout) */}
          {WORKSPACE_HUBS.map((hub) => (
            <div key={hub.id} className="space-y-1">
              {!collapsed && (
                <p className="sr-sb-label px-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9CA3AF] dark:text-zinc-500 truncate whitespace-nowrap overflow-hidden">
                  {hub.title[lang]}
                </p>
              )}
              <div className="space-y-0.5">
                {hub.modules.map((mod) => {
                  const Icon = mod.icon;
                  const active = activeModule === mod.id;
                  const allowed = canAccessModule(currentUser.role, mod.id);
                  const badge = moduleBadges[mod.id];
                  return (
                    <div key={mod.id} className="relative group">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        transition={{ duration: 0.1, ease: MOTION_EASE }}
                        onClick={() => {
                          setActiveModule(mod.id);
                          onAfterSelect?.();
                        }}
                        className={`w-full flex items-center gap-2.5 rounded-[10px] h-9 px-2.5 text-[12.5px] font-medium transition-colors cursor-pointer relative whitespace-nowrap overflow-hidden ${
                          collapsed ? 'justify-center px-0' : 'justify-between'
                        } ${
                          active
                            ? 'text-white dark:text-[#111315] font-semibold'
                            : allowed
                            ? 'text-[#374151] dark:text-zinc-300 hover:bg-black/[0.045] dark:hover:bg-white/[0.07]'
                            : 'text-[#9CA3AF] dark:text-zinc-500 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId={onAfterSelect ? 'drawer-sidebar-active' : 'desktop-sidebar-active'}
                            transition={MOTION_SPRING}
                            className="absolute inset-0 rounded-[10px] bg-[#111315] dark:bg-white shadow-xs"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          {!collapsed && <span className="sr-sb-label truncate">{mod.label[lang]}</span>}
                        </span>
                        {!collapsed && (
                          <span className="sr-sb-label relative z-10 flex items-center gap-1 shrink-0">
                            {!allowed && (
                              <Lock
                                className="w-3 h-3 opacity-60"
                                aria-label={lang === 'vi' ? 'Bị giới hạn theo vai trò' : 'Restricted'}
                              />
                            )}
                            {badge && badge > 0 && (
                              <span
                                className={`min-w-[18px] h-[18px] px-1 rounded-md text-[10px] font-mono tabular-nums font-bold flex items-center justify-center ${
                                  active
                                    ? 'bg-[#2563EB] text-white'
                                    : 'bg-[#2563EB]/12 text-[#2563EB] dark:bg-[#60A5FA]/18 dark:text-[#93C5FD]'
                                }`}
                              >
                                {badge}
                              </span>
                            )}
                          </span>
                        )}
                        {collapsed && badge && badge > 0 && (
                          <span className="z-10 absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#2563EB] dark:bg-[#60A5FA]" />
                        )}
                      </motion.button>
                      {collapsed && !onAfterSelect && (
                        <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#111315] text-white text-[12px] font-medium whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.35)] border border-white/10">
                          {mod.label[lang]}
                          {badge && badge > 0 ? ` (${badge})` : ''}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Settings Hub + PWA Install */}
        <div className="shrink-0 border-t border-[#E5E7EB]/85 dark:border-white/[0.06] px-2.5 py-2.5 space-y-1">
          {SETTINGS_HUB.modules.map((mod) => {
            const Icon = mod.icon;
            const active = activeModule === mod.id;
            const allowed = canAccessModule(currentUser.role, mod.id);
            return (
              <div key={mod.id} className="relative group">
                <button
                  type="button"
                  onClick={() => {
                    setActiveModule(mod.id);
                    onAfterSelect?.();
                  }}
                  className={`w-full flex items-center gap-2.5 rounded-[10px] h-9 px-2.5 text-[12.5px] font-medium transition cursor-pointer whitespace-nowrap overflow-hidden ${
                    collapsed ? 'justify-center px-0' : 'justify-between'
                  } ${
                    active
                      ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315] font-semibold'
                      : allowed
                      ? 'text-[#374151] dark:text-zinc-300 hover:bg-black/[0.045] dark:hover:bg-white/[0.07]'
                      : 'text-[#9CA3AF] dark:text-zinc-500 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="sr-sb-label truncate">{mod.label[lang]}</span>}
                  </span>
                  {!collapsed && !allowed && <Lock className="sr-sb-label w-3 h-3 opacity-60 shrink-0" />}
                </button>
                {collapsed && !onAfterSelect && (
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#111315] text-white text-[12px] font-medium whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.35)] border border-white/10">
                    {mod.label[lang]}
                  </span>
                )}
              </div>
            );
          })}

          {!isInstalled && (
            <button
              type="button"
              onClick={() => {
                setInstallerModalOpen(true);
                onAfterSelect?.();
              }}
              title={collapsed ? (lang === 'vi' ? 'Bộ cài phần mềm' : 'Get App Installer') : undefined}
              className={`w-full flex items-center gap-2.5 rounded-[10px] h-9 px-2.5 text-[12.5px] font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#2563EB] dark:hover:bg-[#3B82F6] transition cursor-pointer whitespace-nowrap overflow-hidden ${
                collapsed ? 'justify-center px-0' : ''
              }`}
            >
              <Download className="w-4 h-4 shrink-0" />
              {!collapsed && (
                <span className="sr-sb-label truncate">
                  {lang === 'vi' ? 'Tải bộ cài / Cài app' : 'Install App'}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderMobileDrawerContent = () => {
    const close = () => setMobileNavOpen(false);
    const allGroups = [...WORKSPACE_HUBS, SETTINGS_HUB];
    return (
      <div className="flex flex-col h-full bg-white/95 dark:bg-[#13171D]/96 text-[#111315] dark:text-[#F3F4F6]">
        {/* Sheet Header */}
        <div className="px-4 pt-safe h-14 shrink-0 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setActiveModule('dashboard');
              close();
            }}
            className="flex items-center gap-2 cursor-pointer"
          >
            <SunriseLogo variant="full" size="sm" />
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={close}
            aria-label={lang === 'vi' ? 'Đóng menu' : 'Close menu'}
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/[0.08] flex items-center justify-center text-slate-600 dark:text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </motion.button>
        </div>

        <div className="flex-1 overflow-y-auto touch-scroll px-3.5 py-3.5 space-y-4">
          {/* Quick Utility Grid (Currency, Language, Theme, Guide) */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => setDisplayCurrency(state.company.displayCurrency === 'USD' ? 'VND' : 'USD')}
              className="flex flex-col items-center justify-center gap-1 min-h-[54px] rounded-xl bg-slate-100/90 dark:bg-white/[0.06] border border-slate-200/70 dark:border-white/[0.08] text-[11px] font-semibold tabular-nums active:scale-95 transition cursor-pointer"
            >
              <span className="font-mono text-xs text-[#2563EB] dark:text-[#60A5FA]">{state.company.displayCurrency}</span>
              <span className="text-[10px] text-slate-500 dark:text-zinc-400">{lang === 'vi' ? 'Tiền tệ' : 'Curr'}</span>
            </button>
            <button
              type="button"
              onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
              className="flex flex-col items-center justify-center gap-1 min-h-[54px] rounded-xl bg-slate-100/90 dark:bg-white/[0.06] border border-slate-200/70 dark:border-white/[0.08] text-[11px] font-semibold active:scale-95 transition cursor-pointer"
            >
              <span className="font-mono text-xs text-sky-600 dark:text-sky-400">{lang.toUpperCase()}</span>
              <span className="text-[10px] text-slate-500 dark:text-zinc-400">{lang === 'vi' ? 'Ngôn ngữ' : 'Lang'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="flex flex-col items-center justify-center gap-1 min-h-[54px] rounded-xl bg-slate-100/90 dark:bg-white/[0.06] border border-slate-200/70 dark:border-white/[0.08] text-[11px] font-semibold active:scale-95 transition cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
              <span className="text-[10px] text-slate-500 dark:text-zinc-400">{theme === 'dark' ? (lang === 'vi' ? 'Tối' : 'Dark') : (lang === 'vi' ? 'Sáng' : 'Light')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                setGuideModalOpen(true);
              }}
              className="flex flex-col items-center justify-center gap-1 min-h-[54px] rounded-xl bg-blue-50/90 dark:bg-blue-950/40 border border-blue-200/70 dark:border-blue-800/40 text-[11px] font-semibold active:scale-95 transition cursor-pointer"
            >
              <HelpCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="text-[10px] text-blue-700 dark:text-blue-300">{lang === 'vi' ? 'Hướng dẫn' : 'Guide'}</span>
            </button>
          </div>

          {/* Compact Season Selector */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
            {([
              { id: 'default', vi: 'Mặc định', en: 'Clean' },
              { id: 'spring', vi: 'Xuân', en: 'Spring' },
              { id: 'summer', vi: 'Hè', en: 'Summer' },
              { id: 'autumn', vi: 'Thu', en: 'Autumn' },
              { id: 'winter', vi: 'Đông', en: 'Winter' },
            ] as const).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSeason(s.id)}
                className={`px-2.5 h-8 rounded-lg text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                  season === s.id
                    ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315]'
                    : 'bg-slate-100/80 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300'
                }`}
              >
                {lang === 'vi' ? s.vi : s.en}
              </button>
            ))}
          </div>

          {/* Compact 2-Column Hub Module Grid */}
          <div className="space-y-3.5">
            {allGroups.map((hub) => (
              <div key={hub.id}>
                <p className="px-1 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-zinc-500">
                  {hub.title[lang]}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {hub.modules.map((mod) => {
                    const Icon = mod.icon;
                    const active = activeModule === mod.id;
                    const allowed = canAccessModule(currentUser.role, mod.id);
                    const badge = moduleBadges[mod.id];
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => {
                          setActiveModule(mod.id);
                          close();
                        }}
                        className={`relative flex items-center gap-2 min-h-[44px] px-2.5 rounded-xl border text-left transition active:scale-[0.97] cursor-pointer ${
                          active
                            ? 'bg-[#111315] text-white border-[#111315] dark:bg-white dark:text-[#111315] dark:border-white shadow-sm'
                            : allowed
                            ? 'bg-slate-50/90 dark:bg-white/[0.045] border-slate-200/75 dark:border-white/[0.08] text-slate-800 dark:text-zinc-200'
                            : 'bg-slate-50/40 dark:bg-white/[0.02] border-slate-200/50 dark:border-white/[0.04] text-slate-400 dark:text-zinc-500'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="text-[12px] font-medium truncate flex-1">{mod.shortLabel[lang]}</span>
                        {!allowed ? (
                          <Lock className="w-3 h-3 opacity-60 shrink-0" />
                        ) : badge && badge > 0 ? (
                          <span className="min-w-[16px] h-4 px-1 rounded-md bg-[#2563EB] dark:bg-[#2563EB] text-[9.5px] font-mono tabular-nums font-bold text-white flex items-center justify-center shrink-0">
                            {badge}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 mt-3 border-t border-slate-200/70 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                close();
                setInstallerModalOpen(true);
              }}
              className="w-full flex items-center justify-center gap-2 h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{lang === 'vi' ? 'Tải bộ cài / Cài lên máy' : 'Download Installer / Install App'}</span>
            </button>
          </div>
        </div>

        {/* Bottom User Profile & Sign Out */}
        <div className="shrink-0 p-3 pb-safe border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-white/[0.03]">
          <button
            type="button"
            onClick={() => {
              setActiveModule('profile');
              close();
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
          >
            <UserAvatar name={currentUser.name} avatarUrl={currentUser.avatarUrl} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">{currentUser.name}</p>
              <p className="text-[10.5px] text-slate-500 dark:text-zinc-400 truncate">
                {ROLE_LABELS[currentUser.role].shortLabel}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              close();
              if (firebaseUser) void signOutCloud();
              signOut();
            }}
            aria-label={dict.signOut}
            className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen w-full sm:p-2.5 lg:p-4 text-[#111315] dark:text-[#F3F4F6] relative transition-colors duration-300">
      <SeasonalEffects />

      {/* macOS Frosted Glass Window Frame */}
      <div className="sunrise-ambient-canvas relative z-10 w-full max-w-[1600px] mx-auto min-h-screen sm:min-h-[calc(100vh-1.25rem)] lg:min-h-[calc(100vh-2rem)] flex overflow-x-clip sm:rounded-[24px] border-0 sm:border border-slate-900/[0.06] dark:border-white/[0.08] shadow-none sm:shadow-[0_20px_60px_rgba(15,23,42,0.09)] dark:sm:shadow-[0_24px_70px_rgba(0,0,0,0.65)]">
        {/* Desktop Bento Sidebar (244px <-> 68px, compositor-friendly CSS transition) */}
        <aside
          style={{ width: sidebarCollapsed ? 68 : 244 }}
          className="sr-sidebar-smooth hidden lg:flex flex-col shrink-0 bg-white dark:bg-[#111216] border-r border-slate-900/[0.06] dark:border-white/[0.07] sticky top-0 h-screen sm:h-[calc(100vh-1.25rem)] lg:h-[calc(100vh-2rem)] z-20 sm:rounded-l-[24px] overflow-x-hidden"
        >
          {renderSidebarContent(sidebarCollapsed)}
        </aside>

        {/* Mobile / Tablet Slide-in Compact Hub Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <motion.div
              key="mobile-nav-wrap"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: MOTION_EASE }}
              className="fixed inset-0 z-50 lg:hidden flex"
            >
              <div
                className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
                onClick={() => setMobileNavOpen(false)}
              />
              <motion.aside
                key="mobile-nav-drawer"
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={MOTION_SPRING}
                className="relative z-10 w-[320px] max-w-[88vw] h-[100dvh] border-r border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
              >
                {renderMobileDrawerContent()}
              </motion.aside>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Content Area */}
        <div className="flex-1 min-w-0 flex flex-col overflow-x-clip">
          {/* Compact Bento Header Bar (zero heavy blur on mobile for 60fps scroll) */}
          <header className="sr-gpu-layer sticky top-0 z-30 min-h-[52px] md:min-h-14 w-full bg-white dark:bg-[#111216] lg:bg-white/90 lg:dark:bg-[#111216]/90 lg:backdrop-blur-md border-b border-slate-900/[0.06] dark:border-white/[0.08] px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-2.5 lg:gap-3 pt-safe sm:rounded-tr-[24px]">
            <SeasonalHeaderTrim />
            <SyncPulseBar active={syncPendingCount > 0} />
            {/* Left: Traffic Lights + Breadcrumb (mobile uses bottom dock Menu, no duplicate top-left hamburger) */}
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 overflow-hidden shrink">
              <div className="hidden sm:flex items-center gap-1.5 shrink-0 mr-1" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F57] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.18)]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#FEBC2E] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.18)]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#28C840] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.18)]" />
              </div>
              <span className="hidden sm:block h-4 w-px bg-[#E5E7EB] dark:bg-white/10 shrink-0" aria-hidden="true" />
              <div className="flex items-center gap-1.5 text-sm min-w-0 overflow-hidden">
                {activeHub && (
                  <>
                    <span className="hidden 2xl:inline text-[#6B7280] dark:text-zinc-400 whitespace-nowrap text-xs font-medium">
                      {activeHub.title[lang]}
                    </span>
                    <ChevronRight className="hidden 2xl:inline w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
                  </>
                )}
                <span className="font-display font-semibold text-[15px] text-[#111315] dark:text-white truncate">
                  {getHubModuleMeta(activeModule).label[lang]}
                </span>
              </div>
            </div>

          {/* Center: Global Search / Command Palette Trigger */}
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="hidden md:flex items-center gap-2 flex-1 min-w-[84px] max-w-[160px] lg:max-w-[210px] 2xl:max-w-[280px] px-2.5 py-1.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500 dark:text-slate-400 hover:border-blue-400/60 transition cursor-pointer overflow-hidden touch-manipulation"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate flex-1 text-left">{dict.searchPlaceholder}</span>
            <span className="hidden 2xl:inline-flex items-center gap-0.5 font-mono text-[10px] text-slate-400 shrink-0">
              <Command className="w-3 h-3" />K
            </span>
          </button>

          {/* Right: Status Widget (Desktop & Tablet only) + Utility Actions + Primary CTA */}
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <HeaderStatusWidget />
            <span
              className="hidden md:block h-4 w-px bg-slate-200/90 dark:bg-slate-700/80 mx-1 lg:mx-1.5 shrink-0"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Search"
              className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer touch-manipulation"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            {/* Currency Toggle USD / VND */}
            <motion.button
              type="button"
              whileHover={{ y: -1, scale: 1.03 }}
              whileTap={{ scale: 0.92 }}
              transition={MOTION_TACTILE}
              onClick={() => setDisplayCurrency(state.company.displayCurrency === 'USD' ? 'VND' : 'USD')}
              className="hidden sm:inline-flex items-center justify-center min-h-[36px] px-2 py-1 rounded-lg text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap touch-manipulation"
              title={lang === 'vi' ? 'Đổi tiền tệ hiển thị USD / VND' : 'Toggle display currency USD / VND'}
            >
              <RollingNumber value={state.company.displayCurrency} />
            </motion.button>

            {/* Language Toggle VI / EN (Tablet/Desktop; mobile uses Quick Utility drawer) */}
            <motion.button
              type="button"
              whileHover={{ y: -1, scale: 1.03 }}
              whileTap={{ scale: 0.92 }}
              transition={MOTION_TACTILE}
              onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
              className="hidden sm:inline-flex items-center justify-center min-h-[36px] min-w-[34px] px-2 py-1 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap touch-manipulation"
              title={dict.language}
            >
              <RollingNumber value={lang === 'vi' ? 'VI' : 'EN'} />
            </motion.button>

            {/* Vietnamese 4-Season Switcher (Tablet/Desktop; mobile uses Quick Utility drawer) */}
            <div className="hidden sm:block">
              <SeasonSwitcher compact />
            </div>

            {/* Step-by-Step Guide Trigger */}
            <motion.button
              type="button"
              whileHover={{ y: -1, scale: 1.03 }}
              whileTap={{ scale: 0.93 }}
              transition={MOTION_TACTILE}
              onClick={() => {
                setGuideModalOpen(true);
                setNotifOpen(false);
                setProfileOpen(false);
              }}
              aria-label={lang === 'vi' ? 'Hướng dẫn sử dụng' : 'Open user guide'}
              title={lang === 'vi' ? 'Hướng dẫn từng bước' : 'Step-by-step guide'}
              className="hidden sm:inline-flex group items-center justify-center gap-1 min-h-[36px] min-w-[36px] 2xl:px-2.5 rounded-xl text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50/75 dark:bg-blue-950/45 hover:bg-blue-100/80 dark:hover:bg-blue-950/75 transition-colors cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <HelpCircle className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:rotate-12" />
              <span className="hidden 2xl:inline">{lang === 'vi' ? 'Hướng dẫn' : 'Guide'}</span>
            </motion.button>

            {/* Theme Toggle with smooth Sun/Moon rotation */}
            <motion.button
              type="button"
              whileHover={{ y: -1, scale: 1.05 }}
              whileTap={{ scale: 0.9, rotate: 18 }}
              transition={MOTION_TACTILE}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={dict.theme}
              className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] flex items-center justify-center rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer touch-manipulation overflow-hidden"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={theme}
                  initial={{ opacity: 0, rotate: -60, scale: 0.65 }}
                  animate={{ opacity: 1, rotate: 0, scale: 1 }}
                  exit={{ opacity: 0, rotate: 60, scale: 0.65 }}
                  transition={{ duration: 0.18, ease: MOTION_EASE }}
                  className="flex items-center justify-center"
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                </motion.span>
              </AnimatePresence>
            </motion.button>

            {/* High Contrast Toggle */}
            <motion.button
              type="button"
              whileHover={{ y: -1, scale: 1.05 }}
              whileTap={{ scale: 0.92 }}
              transition={MOTION_TACTILE}
              onClick={() => setHighContrast(!highContrast)}
              aria-label={dict.highContrast}
              title={dict.highContrast}
              className={`hidden 2xl:inline-flex p-1.5 rounded-xl transition-colors cursor-pointer ${
                highContrast
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Contrast className="w-4 h-4" />
            </motion.button>

            {/* Workspace Local Chat Toggle (Tablet/Desktop header; mobile uses bottom nav) */}
            <motion.button
              type="button"
              whileHover={{ y: -1, scale: 1.05 }}
              whileTap={{ scale: 0.92 }}
              transition={MOTION_TACTILE}
              onClick={() => {
                toggleWorkspaceChat();
                setNotifOpen(false);
                setProfileOpen(false);
              }}
              aria-label={dict.workspaceChat}
              title={`${dict.workspaceChat} (Ctrl+Shift+M)`}
              className={`hidden md:inline-flex items-center justify-center relative min-w-[36px] min-h-[36px] rounded-xl transition-colors cursor-pointer touch-manipulation ${
                chatDockedOpen || mobileChatOpen
                  ? 'bg-blue-600/14 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <AnimatePresence>
                {unreadChatCount > 0 && (
                  <motion.span
                    key="chat-badge"
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    transition={MOTION_TACTILE}
                    className="absolute -top-0.5 -right-0.5 min-w-[15px] h-3.5 px-1 rounded-md bg-blue-600 text-[9px] font-mono tabular-nums font-bold text-white flex items-center justify-center"
                  >
                    {unreadChatCount}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>

            {/* Notification Center (with ringing bell micro-interaction) */}
            <div className="relative">
              <motion.button
                type="button"
                whileHover={{ y: -1, scale: 1.05 }}
                whileTap={{ scale: 0.92 }}
                transition={MOTION_TACTILE}
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                  setMobileChatOpen(false);
                }}
                aria-label={dict.notifications}
                className="relative min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] flex items-center justify-center rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer touch-manipulation"
              >
                <Bell className={`w-4 h-4 ${totalUnreadBell > 0 ? 'sr-bell-ring' : ''}`} />
                <AnimatePresence>
                  {totalUnreadBell > 0 && (
                    <motion.span
                      key="bell-badge"
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      exit={{ scale: 0 }}
                      transition={MOTION_TACTILE}
                      className="absolute -top-0.5 -right-0.5 min-w-[15px] h-3.5 px-1 rounded-md bg-rose-600 text-[9px] font-mono tabular-nums font-bold text-white flex items-center justify-center"
                    >
                      {totalUnreadBell}
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>

              <AnimatePresence>
              {notifOpen && (
                <motion.div
                  key="notif-popover"
                  variants={POPOVER_VARIANTS}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  transition={{ duration: 0.16, ease: MOTION_EASE }}
                  className="fixed inset-x-3 top-[calc(3.25rem+env(safe-area-inset-top))] sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-96 glass-panel-solid rounded-2xl shadow-2xl overflow-hidden z-50"
                >
                  <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">{dict.notifications}</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => updateNotificationPrefs({ doNotDisturb: !notificationPrefs.doNotDisturb })}
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                          notificationPrefs.doNotDisturb
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <BellOff className="w-3 h-3" />
                        <span>{notificationPrefs.doNotDisturb ? 'DND ON' : 'DND'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {dict.markAllRead}
                      </button>
                    </div>
                  </div>
                  <div className="px-3 py-2.5 border-b border-slate-200/70 dark:border-slate-800 bg-blue-50/50 dark:bg-blue-950/25">
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        setNoticesModalOpen(true);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-200/70 dark:border-blue-900/60 hover:border-blue-400 text-left transition cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Megaphone className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {lang === 'vi' ? 'Bảng tin & Cập nhật quan trọng' : 'Important Updates Center'}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {importantNotices.unacknowledgedNotices.length > 0
                              ? lang === 'vi'
                                ? `${importantNotices.unacknowledgedNotices.length} thông báo chưa xác nhận`
                                : `${importantNotices.unacknowledgedNotices.length} unacknowledged notice(s)`
                              : lang === 'vi'
                              ? 'Đã đọc tất cả cập nhật quan trọng'
                              : 'All important notices acknowledged'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800 max-h-72 overflow-y-auto">
                    {state.notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setActiveModule(n.module);
                          setNotifOpen(false);
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition cursor-pointer ${
                          !n.read ? 'bg-blue-50/45 dark:bg-blue-950/25' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {n.title}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {n.category ? `${n.category} · ` : ''}
                            {n.timestamp.slice(11, 16)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
              </AnimatePresence>
            </div>

            {/* Profile & Role Switcher Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                aria-label="User profile menu"
                className="flex items-center gap-2 p-1 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <UserAvatar name={currentUser.name} avatarUrl={currentUser.avatarUrl} size="sm" />
              </button>

              <AnimatePresence>
              {profileOpen && (
                <motion.div
                  key="profile-popover"
                  variants={POPOVER_VARIANTS}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  transition={{ duration: 0.16, ease: MOTION_EASE }}
                  className="fixed inset-x-3 top-[calc(3.25rem+env(safe-area-inset-top))] sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-72 glass-panel-solid rounded-2xl shadow-2xl overflow-hidden z-50"
                >
                  <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{currentUser.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{currentUser.email}</p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${ROLE_LABELS[currentUser.role].badgeColor}`}>
                        {lang === 'vi' ? `Cấp ${ROLE_LABELS[currentUser.role].tier}` : `Tier ${ROLE_LABELS[currentUser.role].tier}`} · {ROLE_LABELS[currentUser.role].shortLabel}
                      </span>
                    </div>
                  </div>
                  <div className="p-2 space-y-1">
                    <label className="flex items-center justify-between px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <span>{dict.reducedMotion}</span>
                      <input
                        type="checkbox"
                        checked={reducedMotion}
                        onChange={(e) => setReducedMotion(e.target.checked)}
                        className="accent-blue-600"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveModule('profile');
                        setProfileOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {dict.modules.profile}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        setInstallerModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {lang === 'vi' ? 'Bộ cài phần mềm (Windows / Mac / ĐT)' : 'Software Installer (Win / Mac / Mobile)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        if (firebaseUser) void signOutCloud();
                        signOut();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      {dict.signOut}
                    </button>
                  </div>
                </motion.div>
              )}
              </AnimatePresence>
            </div>

            {/* Single Primary Header CTA (strictly 2xl+ so mobile header stays uncluttered) */}
            <div className="hidden 2xl:flex shrink-0 ml-1">
              <PrimaryButton
                size="sm"
                className="whitespace-nowrap"
                onClick={() => setActiveModule('quotations')}
              >
                {dict.quickNewQuote}
              </PrimaryButton>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-3 sm:p-5 lg:p-6 pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-6 w-full max-w-[1440px] mx-auto overflow-x-clip">
          {activeModule !== 'dashboard' && (
            <HubSubNav
              activeModule={activeModule}
              lang={lang}
              badges={moduleBadges}
              canAccess={(mod) => canAccessModule(currentUser.role, mod)}
              onNavigate={(mod) => setActiveModule(mod)}
            />
          )}
          {activeModule !== 'dashboard' && (
            <ModuleGuideBanner
              moduleId={activeModule}
              lang={lang}
              completedStepIds={completedGuideSteps}
              onToggleStep={toggleGuideStep}
              onOpenFullGuide={() => setGuideModalOpen(true)}
              compact={activeModule === 'connect'}
            />
          )}
          {cloudSyncIssue && (
            <div role="alert" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
              <strong>{lang === 'vi' ? 'Đồng bộ dữ liệu cần xử lý: ' : 'Data sync needs attention: '}</strong>{cloudSyncIssue}
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Fixed Right Command Rail (Desktop xl+: keeps iPad landscape spacious for ERP tables) */}
      {chatDockedOpen && (
        <aside className="hidden xl:flex flex-col shrink-0 w-[280px] 2xl:w-[300px] bg-white/75 dark:bg-[#16191D]/75 backdrop-blur-xl border-l border-[#E5E7EB] dark:border-white/[0.07] sticky top-0 h-screen sm:h-[calc(100vh-1.25rem)] lg:h-[calc(100vh-2rem)] z-20 sm:rounded-r-[22px]">
          <div className="h-[46%] min-h-0 border-b border-[#E5E7EB] dark:border-white/[0.07]">
            <QuickOpsRailPanel
              onNavigateModule={(mod) => setActiveModule(mod)}
              onCollapseRail={() => setChatDockedOpen(false)}
              onOpenScheduleChecker={() => setScheduleModalOpen(true)}
              onOpenTracking={(mode) => setTrackingModalMode(mode)}
            />
          </div>
          <div className="h-[54%] min-h-0">
            <WorkspaceChatPanel
              variant="docked"
              onNavigateModule={(mod) => setActiveModule(mod)}
            />
          </div>
        </aside>
      )}
      </div> {/* End macOS Frosted Glass Window Frame */}

      {/* Flush Native Bento Mobile Bottom Tab Bar (<lg) */}
      <nav
        aria-label={lang === 'vi' ? 'Thanh điều hướng di động' : 'Mobile bottom navigation'}
        className="sr-gpu-layer lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white dark:bg-[#111216] border-t border-slate-900/[0.08] dark:border-white/[0.09] px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1"
      >
        {[
          { id: 'dashboard' as ModuleId, label: lang === 'vi' ? 'Tổng quan' : 'Home', Icon: HOME_MODULE.icon },
          { id: 'quotations' as ModuleId, label: lang === 'vi' ? 'Báo giá' : 'Quotes', Icon: FileSpreadsheet, badge: moduleBadges.quotations },
          { id: 'shipments' as ModuleId, label: lang === 'vi' ? 'Lô hàng' : 'Jobs', Icon: Ship },
          { id: 'connect' as ModuleId, label: lang === 'vi' ? 'Chat' : 'Chat', Icon: MessageSquare, badge: moduleBadges.connect },
        ].map(({ id, label, Icon, badge }) => {
          const active = activeModule === id;
          return (
            <motion.button
              key={id}
              type="button"
              whileTap={{ scale: 0.92 }}
              transition={MOTION_TACTILE}
              onClick={() => {
                setActiveModule(id);
                setMobileChatOpen(false);
              }}
              className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-2xl text-[10.5px] font-semibold transition-colors cursor-pointer touch-manipulation ${
                active
                  ? 'text-[#2563EB] dark:text-[#60A5FA]'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="mobile-bottom-active"
                  transition={{ type: 'spring', stiffness: 580, damping: 42, mass: 0.45 }}
                  className="absolute inset-x-2 inset-y-0.5 rounded-xl bg-[#2563EB]/10 dark:bg-[#60A5FA]/14"
                  aria-hidden="true"
                />
              )}
              <Icon className={`relative z-10 w-[20px] h-[20px] mb-0.5 ${active ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
              <span className="relative z-10 truncate max-w-full px-0.5 leading-tight">{label}</span>
              {badge && badge > 0 && (
                <span className="z-10 absolute top-0.5 right-3 min-w-[16px] h-[16px] px-1 rounded-full bg-[#2563EB] text-[9px] font-mono tabular-nums font-bold text-white flex items-center justify-center ring-2 ring-white dark:ring-[#111216]">
                  {badge}
                </span>
              )}
            </motion.button>
          );
        })}
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          transition={MOTION_TACTILE}
          onClick={() => setMobileNavOpen(true)}
          className="flex flex-col items-center justify-center min-h-[48px] rounded-2xl text-[10.5px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer touch-manipulation"
        >
          <Menu className="w-[20px] h-[20px] mb-0.5 stroke-[1.75]" />
          <span className="leading-tight">{lang === 'vi' ? 'Menu' : 'Menu'}</span>
        </motion.button>
      </nav>

      {/* Command Palette Modal */}
      <AnimatePresence>
      {cmdOpen && (
        <motion.div
          key="cmd-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15, ease: MOTION_EASE }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-slate-950/55 backdrop-blur-xs p-4"
          onClick={() => setCmdOpen(false)}
        >
          <motion.div
            key="cmd-surface"
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={MOTION_SPRING}
            className="glass-panel-solid w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder={dict.searchPlaceholder}
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="text-xs font-mono text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-800/70">
              {searchResults.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">{dict.common.empty}</p>
              ) : (
                searchResults.map((res) => (
                  <button
                    key={res.id}
                    type="button"
                    onClick={() => {
                      setActiveModule(res.targetModule);
                      setCmdOpen(false);
                      setCmdQuery('');
                    }}
                    className="w-full px-4 py-3 text-left hover:bg-blue-50/60 dark:hover:bg-blue-950/30 transition flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{res.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{res.subtitle}</p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 shrink-0">{res.category}</span>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Mobile / Tablet Workspace Chat Drawer (<xl) */}
      <AnimatePresence>
      {mobileChatOpen && (
        <motion.div
          key="mobile-chat-wrap"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: MOTION_EASE }}
          className="fixed inset-0 z-50 xl:hidden flex justify-end"
        >
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
            onClick={() => setMobileChatOpen(false)}
          />
          <motion.aside
            key="mobile-chat-drawer"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={MOTION_SPRING}
            className="relative z-10 w-full sm:w-[440px] md:w-[460px] max-w-full h-[100dvh] glass-panel-solid border-l border-slate-200/80 dark:border-slate-800 shadow-2xl flex flex-col pb-safe"
          >
            <WorkspaceChatPanel
              variant="drawer"
              onClose={() => setMobileChatOpen(false)}
              onNavigateModule={(mod) => setActiveModule(mod)}
            />
          </motion.aside>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Software Installer Center (Windows / macOS / iOS / Android + 15-staff rollout kit) */}
      <AppInstallerModal open={installerModalOpen} onClose={() => setInstallerModalOpen(false)} />

      {/* Offline Banner */}
      <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-banner"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={MOTION_SPRING}
          className="fixed bottom-20 md:bottom-4 left-3 md:left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          {lang === 'vi' ? 'Chế độ ngoại tuyến — Đang dùng dữ liệu bộ nhớ đệm.' : 'Offline Mode — Using cached workspace data.'}
        </motion.div>
      )}
      </AnimatePresence>

      {/* Toast Stack */}
      <div className="fixed bottom-20 md:bottom-4 inset-x-3 sm:left-auto sm:right-4 z-50 flex flex-col gap-2 sm:max-w-sm sm:w-full pointer-events-none">
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'warning' || t.tone === 'error' ? AlertTriangle : Info;
            const toneColor =
              t.tone === 'success'
                ? 'text-emerald-600 dark:text-emerald-400'
                : t.tone === 'error'
                ? 'text-rose-600 dark:text-rose-400'
                : t.tone === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-blue-600 dark:text-blue-400';
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 20, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 36, scale: 0.94 }}
                transition={MOTION_SPRING}
                className="pointer-events-auto relative overflow-hidden glass-panel-solid rounded-2xl px-4 py-3 shadow-2xl flex items-start gap-3"
              >
                <motion.span
                  initial={{ scale: 0, rotate: -70 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ delay: 0.08, ...MOTION_TACTILE }}
                  className="mt-0.5 shrink-0"
                >
                  <Icon className={`w-4 h-4 ${toneColor}`} />
                </motion.span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{t.title}</p>
                  {t.description && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.description}</p>}
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.85 }}
                  onClick={() => dismissToast(t.id)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </motion.button>
                <span
                  aria-hidden="true"
                  className={`sr-toast-progress absolute bottom-0 inset-x-0 h-[2px] ${
                    t.tone === 'success'
                      ? 'bg-emerald-500'
                      : t.tone === 'error'
                      ? 'bg-rose-500'
                      : t.tone === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-[#2563EB] dark:bg-[#60A5FA]'
                  }`}
                />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      <IncomingCustomerRequestPopup enabled={crm.enabled && crm.ready} requests={crm.incomingRequests} lang={lang}
        sessionKey={crm.sessionKey} onAction={crm.action} />

      {/* Guided Step-by-Step Walkthrough Modal */}
      <GuidedTourModal
        open={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        moduleId={activeModule}
        moduleLabel={dict.modules[activeModule]}
        lang={lang}
        completedStepIds={completedGuideSteps}
        onToggleStep={toggleGuideStep}
        onResetModuleProgress={resetGuideSteps}
        onNavigateModule={(mod) => setActiveModule(mod)}
      />

      {/* Important Information & Updates Popup + Modal Center */}
      <ImportantNoticePopup
        modalOpen={noticesModalOpen}
        onCloseModal={() => setNoticesModalOpen(false)}
        onOpenModal={() => setNoticesModalOpen(true)}
        onNavigateModule={(mod) => setActiveModule(mod)}
        lang={lang}
        notices={importantNotices.notices}
        unacknowledgedNotices={importantNotices.unacknowledgedNotices}
        acknowledgedMap={importantNotices.acknowledgedMap}
        isSnoozedToday={importantNotices.isSnoozedToday}
        canPublish={importantNotices.canPublish}
        onAcknowledge={importantNotices.acknowledge}
        onAcknowledgeAll={importantNotices.acknowledgeAll}
        onSnoozeToday={importantNotices.snoozeToday}
        onPublishNotice={importantNotices.publishNotice}
      />

      {/* In-place Sailing Schedule Checker Modal */}
      <ModalDialog
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title={lang === 'vi' ? 'Check lịch tàu trực tiếp' : 'Sailing Schedule Checker'}
        maxWidthClass="max-w-5xl"
      >
        <SailingSchedulePanel compact />
      </ModalDialog>

      {/* In-place Vessel & Cargo Tracking Modal */}
      <ModalDialog
        open={trackingModalMode !== null}
        onClose={() => setTrackingModalMode(null)}
        title={
          trackingModalMode === 'cargo'
            ? lang === 'vi'
              ? 'Tracking Hàng & Container trực tiếp'
              : 'Cargo & Container Tracking'
            : lang === 'vi'
            ? 'Tracking Tàu trực tiếp (Vessel AIS)'
            : 'Vessel Tracking (AIS)'
        }
        maxWidthClass="max-w-5xl"
      >
        <TrackingHubPanel
          initialMode={trackingModalMode || 'vessel'}
          compact
        />
      </ModalDialog>
    </div>
  );
};
