import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import type {
  CustomsClearanceItem,
  FreightSnapshot,
  GlassTheme,
  NavTabId,
  Prospect,
  QueueFilterId,
  QuickCreatePayload,
  Shipment,
} from '../types/freight';
import { QUEUE_FILTERS } from '../data/mockFreightData';
import { freightRepository } from '../services/freightRepository';
import { WindowFrame } from './WindowFrame';
import { GlassSidebar } from './GlassSidebar';
import { TopNav } from './TopNav';
import { QuickActionModal } from './QuickActionModal';
import { OverviewView } from './views/OverviewView';
import { ShipmentsBlView } from './views/ShipmentsBlView';
import { CustomsView } from './views/CustomsView';
import { SchedulesView } from './views/SchedulesView';
import { ProspectsView } from './views/ProspectsView';
import { OpsTeamView } from './views/OpsTeamView';

const THEME_STORAGE_KEY = 'sorrel_glass_theme_v1';
const SIDEBAR_STORAGE_KEY = 'sorrel_sidebar_collapsed_v1';

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'error';
}

function readInitialTheme(): GlassTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access issues
  }
  return 'light';
}

function readInitialCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export const SorrelApp: React.FC = () => {
  const [snapshot, setSnapshot] = useState<FreightSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<NavTabId>('overview');
  const [activeQueue, setActiveQueue] = useState<QueueFilterId | null>(null);
  const [theme, setTheme] = useState<GlassTheme>(readInitialTheme);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readInitialCollapsed);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 2800);
  }, []);

  // Load initial snapshot from repository
  useEffect(() => {
    let alive = true;
    freightRepository.loadSnapshot().then((data) => {
      if (alive) setSnapshot(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Sync Tailwind dark class + localStorage
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  // Synchronized queue-filtered projections
  const filteredShipments = useMemo(() => {
    if (!snapshot) return [];
    if (!activeQueue) return snapshot.shipments;
    return snapshot.shipments.filter((s) => s.queues.includes(activeQueue));
  }, [snapshot, activeQueue]);

  const filteredShipmentIds = useMemo(
    () => new Set(filteredShipments.map((s) => s.id)),
    [filteredShipments]
  );

  const filteredBlTasks = useMemo(() => {
    if (!snapshot) return [];
    if (!activeQueue) return snapshot.blDocumentTasks;
    return snapshot.blDocumentTasks.filter((t) => filteredShipmentIds.has(t.shipmentId));
  }, [snapshot, activeQueue, filteredShipmentIds]);

  const filteredCustomsItems = useMemo(() => {
    if (!snapshot) return [];
    if (!activeQueue) return snapshot.customsItems;
    return snapshot.customsItems.filter((c) => filteredShipmentIds.has(c.shipmentId));
  }, [snapshot, activeQueue, filteredShipmentIds]);

  const filteredSchedules = useMemo(() => {
    if (!snapshot) return [];
    if (!activeQueue) return snapshot.schedules;
    return snapshot.schedules.filter((e) => e.queues.includes(activeQueue));
  }, [snapshot, activeQueue]);

  const filteredProspects = useMemo(() => {
    if (!snapshot) return [];
    if (!activeQueue) return snapshot.prospects;
    const matches = snapshot.prospects.filter((p) => p.queues.includes(activeQueue));
    return matches.length > 0 ? matches : snapshot.prospects;
  }, [snapshot, activeQueue]);

  const filteredActivities = useMemo(() => {
    if (!snapshot) return [];
    if (!activeQueue) return snapshot.activities;
    return snapshot.activities.filter((a) => a.queues.includes(activeQueue));
  }, [snapshot, activeQueue]);

  const queueCounts = useMemo<Record<QueueFilterId, number>>(() => {
    const base: Record<QueueFilterId, number> = {
      cross_trade_id_mz: 0,
      dbscl_non_fruit: 0,
      haiphong_feeder: 0,
      switch_bl_queue: 0,
    };
    if (!snapshot) return base;
    snapshot.shipments.forEach((s) => {
      s.queues.forEach((q) => {
        base[q] = (base[q] ?? 0) + 1;
      });
    });
    return base;
  }, [snapshot]);

  const totalTeuInView = useMemo(
    () => filteredShipments.reduce((sum, s) => sum + s.teu, 0),
    [filteredShipments]
  );

  const openTaskCount = useMemo(
    () => filteredBlTasks.filter((t) => !t.completed).length,
    [filteredBlTasks]
  );

  const activeQueueLabel = useMemo(() => {
    if (!activeQueue) return null;
    return QUEUE_FILTERS.find((q) => q.id === activeQueue)?.label ?? null;
  }, [activeQueue]);

  // Optimistic toggle B/L task
  const handleToggleBlTask = useCallback(
    async (taskId: string) => {
      if (!snapshot) return;
      const target = snapshot.blDocumentTasks.find((t) => t.id === taskId);
      if (!target) return;
      const nextCompleted = !target.completed;
      const previous = snapshot;

      const updated: FreightSnapshot = {
        ...snapshot,
        blDocumentTasks: snapshot.blDocumentTasks.map((t) =>
          t.id === taskId ? { ...t, completed: nextCompleted } : t
        ),
        activities: [
          {
            id: `act-${Date.now()}`,
            timestamp: new Date().toTimeString().slice(0, 5),
            actor: 'Minh Anh',
            action: nextCompleted ? 'completed task on' : 'reopened task on',
            target: target.bookingNo,
            tone: nextCompleted ? 'success' : 'neutral',
            queues:
              snapshot.shipments.find((s) => s.id === target.shipmentId)?.queues ?? [],
          },
          ...snapshot.activities.slice(0, 7),
        ],
      };

      setSnapshot(updated);
      try {
        await freightRepository.toggleBlTask(taskId, nextCompleted);
        freightRepository.saveSnapshot(updated);
        showToast(nextCompleted ? 'B/L task marked complete' : 'B/L task reopened');
      } catch {
        setSnapshot(previous);
        showToast('Failed to update task — reverted', 'error');
      }
    },
    [snapshot, showToast]
  );

  // Optimistic customs status update
  const handleUpdateCustomsStatus = useCallback(
    async (itemId: string, status: CustomsClearanceItem['status']) => {
      if (!snapshot) return;
      const previous = snapshot;
      const timestamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const updated: FreightSnapshot = {
        ...snapshot,
        customsItems: snapshot.customsItems.map((c) =>
          c.id === itemId ? { ...c, status, updatedAt: timestamp } : c
        ),
      };
      setSnapshot(updated);
      try {
        await freightRepository.updateCustomsStatus(itemId, status);
        showToast(`Customs status set to ${status.replace('_', ' ')}`);
      } catch {
        setSnapshot(previous);
        showToast('Could not update customs status', 'error');
      }
    },
    [snapshot, showToast]
  );

  // Optimistic Ops Team messaging
  const handleSendMessage = useCallback(
    async (threadId: string, body: string) => {
      if (!snapshot) return;
      const optimisticId = `msg-opt-${Date.now()}`;
      const optimisticMsg = {
        id: optimisticId,
        threadId,
        senderName: 'You',
        senderSide: 'me' as const,
        timestamp: new Date().toTimeString().slice(0, 5),
        body,
      };
      const previous = snapshot;
      setSnapshot({
        ...snapshot,
        opsMessages: [...snapshot.opsMessages, optimisticMsg],
      });
      try {
        const persisted = await freightRepository.sendOpsMessage({
          threadId,
          senderName: 'You',
          senderSide: 'me',
          body,
        });
        setSnapshot((curr) =>
          curr
            ? {
                ...curr,
                opsMessages: curr.opsMessages.map((m) =>
                  m.id === optimisticId ? persisted : m
                ),
              }
            : curr
        );
      } catch {
        setSnapshot(previous);
        showToast('Message failed to send', 'error');
      }
    },
    [snapshot, showToast]
  );

  // Quick Create booking or prospect
  const handleQuickCreate = useCallback(
    async (payload: QuickCreatePayload) => {
      if (!snapshot) return;
      try {
        const created = await freightRepository.createQuickItem(payload);
        if (payload.kind === 'booking') {
          const shp = created as Shipment;
          setSnapshot((curr) =>
            curr
              ? {
                  ...curr,
                  shipments: [shp, ...curr.shipments],
                  activities: [
                    {
                      id: `act-${Date.now()}`,
                      timestamp: new Date().toTimeString().slice(0, 5),
                      actor: 'Minh Anh',
                      action: 'created booking',
                      target: shp.bookingNo,
                      tone: 'info',
                      queues: shp.queues,
                    },
                    ...curr.activities.slice(0, 7),
                  ],
                }
              : curr
          );
          setActiveTab('shipments');
          showToast(`Booking ${shp.bookingNo} created`);
        } else {
          const prp = created as Prospect;
          setSnapshot((curr) =>
            curr
              ? {
                  ...curr,
                  prospects: [prp, ...curr.prospects],
                }
              : curr
          );
          setActiveTab('prospects');
          showToast(`Prospect ${prp.companyName} added`);
        }
      } catch {
        showToast('Could not save new record', 'error');
      }
    },
    [snapshot, showToast]
  );

  const handleResetDemo = useCallback(() => {
    const fresh = freightRepository.resetToSeed();
    setSnapshot(fresh);
    setActiveQueue(null);
    showToast('Mock dataset reset to defaults');
  }, [showToast]);

  const renderActiveView = () => {
    if (!snapshot) {
      return (
        <div className="h-64 flex items-center justify-center text-[13px] text-[#6B7280] dark:text-zinc-400">
          Loading SORREL Freight workspace...
        </div>
      );
    }

    switch (activeTab) {
      case 'overview':
        return (
          <OverviewView
            shipments={filteredShipments}
            blTasks={filteredBlTasks}
            schedules={filteredSchedules}
            weeklyTeu={snapshot.weeklyTeu}
            activities={filteredActivities}
            onNavigateTab={setActiveTab}
            onToggleBlTask={handleToggleBlTask}
            activeQueueLabel={activeQueueLabel}
          />
        );
      case 'shipments':
        return (
          <ShipmentsBlView
            mode="shipments"
            shipments={filteredShipments}
            blTasks={filteredBlTasks}
            onToggleBlTask={handleToggleBlTask}
          />
        );
      case 'bl_trade':
        return (
          <ShipmentsBlView
            mode="bl_trade"
            shipments={filteredShipments}
            blTasks={filteredBlTasks}
            onToggleBlTask={handleToggleBlTask}
          />
        );
      case 'customs':
        return (
          <CustomsView
            shipments={filteredShipments}
            customsItems={filteredCustomsItems}
            onUpdateCustomsStatus={handleUpdateCustomsStatus}
          />
        );
      case 'schedules':
        return (
          <SchedulesView
            schedules={filteredSchedules}
            shipments={filteredShipments}
          />
        );
      case 'prospects':
        return <ProspectsView prospects={filteredProspects} />;
      case 'ops_team':
        return (
          <OpsTeamView
            threads={snapshot.opsThreads}
            messages={snapshot.opsMessages}
            onSendMessage={handleSendMessage}
          />
        );
      default:
        return null;
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <WindowFrame
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        activeQueue={activeQueue}
        onClearQueue={() => setActiveQueue(null)}
        onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        onResetDemoData={handleResetDemo}
        sidebar={
          <GlassSidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            activeQueue={activeQueue}
            onSelectQueue={setActiveQueue}
            queueCounts={queueCounts}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
            onOpenQuickCreate={() => setQuickModalOpen(true)}
            mobileOpen={mobileSidebarOpen}
            onCloseMobile={() => setMobileSidebarOpen(false)}
            openTaskCount={openTaskCount}
          />
        }
        topNav={
          <TopNav
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            filteredCount={filteredShipments.length}
            totalTeu={totalTeuInView}
          />
        }
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${activeTab}-${activeQueue ?? 'all'}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {renderActiveView()}
          </motion.div>
        </AnimatePresence>
      </WindowFrame>

      <QuickActionModal
        open={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
        defaultQueue={activeQueue}
        onSubmit={handleQuickCreate}
      />

      {/* Obsidian Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[12px] bg-[#111315] text-white border border-white/10 shadow-[0_14px_38px_rgba(0,0,0,0.35)] text-[12.5px] font-medium"
          >
            {toast.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
};
