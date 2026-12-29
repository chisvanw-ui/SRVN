import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Compass,
  Lightbulb,
  Map,
  RotateCcw,
} from 'lucide-react';
import { getLogisticsGlossary, getModuleGuide, getQuickStartPath } from '../../domain/guideContent';
import type { Language, ModuleId } from '../../domain/types';
import { ModalDialog, PrimaryButton, SecondaryButton, SegmentedTabs } from '../ui/GlassPrimitives';

interface GuidedTourModalProps {
  open: boolean;
  onClose: () => void;
  moduleId: ModuleId;
  moduleLabel: string;
  lang: Language;
  completedStepIds: string[];
  onToggleStep: (stepId: string) => void;
  onResetModuleProgress: (stepIds: string[]) => void;
  onNavigateModule: (moduleId: ModuleId) => void;
}

type GuideTab = 'current' | 'quickstart' | 'glossary';

export const GuidedTourModal: React.FC<GuidedTourModalProps> = ({
  open,
  onClose,
  moduleId,
  moduleLabel,
  lang,
  completedStepIds,
  onToggleStep,
  onResetModuleProgress,
  onNavigateModule,
}) => {
  const [activeTab, setActiveTab] = useState<GuideTab>('current');
  const [stepIndex, setStepIndex] = useState(0);

  const guide = getModuleGuide(moduleId, lang);
  const quickStart = getQuickStartPath(lang);
  const glossary = getLogisticsGlossary(lang);

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open, moduleId]);

  const currentStep = guide.steps[Math.min(stepIndex, Math.max(0, guide.steps.length - 1))];
  const completedInModule = guide.steps.filter((s) => completedStepIds.includes(s.id)).length;
  const pct = guide.steps.length > 0 ? Math.round((completedInModule / guide.steps.length) * 100) : 0;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
      title={lang === 'vi' ? 'Hướng dẫn sử dụng Sunrise OS' : 'Sunrise OS Guided Walkthrough'}
      subtitle={
        lang === 'vi'
          ? 'Thiết kế ngắn gọn theo từng bước giúp người mới làm quen và thao tác chính xác ngay.'
          : 'Clear step-by-step instructions designed for newcomers to get productive right away.'
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as GuideTab)}
            tabs={[
              {
                id: 'current',
                label: lang === 'vi' ? 'Hướng dẫn trang này' : 'This page',
                count: guide.steps.length,
              },
              {
                id: 'quickstart',
                label: lang === 'vi' ? 'Lộ trình người mới' : 'Quick start path',
                count: quickStart.length,
              },
              {
                id: 'glossary',
                label: lang === 'vi' ? 'Từ điển & Phím tắt' : 'Glossary & Shortcuts',
                count: glossary.length,
              },
            ]}
          />
          {activeTab === 'current' && completedInModule > 0 && (
            <button
              type="button"
              onClick={() => onResetModuleProgress(guide.steps.map((s) => s.id))}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Đặt lại tiến độ' : 'Reset progress'}
            </button>
          )}
        </div>

        {/* Tab 1: Current Module Interactive Walkthrough */}
        {activeTab === 'current' && currentStep && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Compass className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {moduleLabel}
                  </h4>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {guide.audience}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-xs font-semibold text-blue-700 dark:text-blue-400">
                  {completedInModule}/{guide.steps.length} ({pct}%)
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {guide.purpose}
              </p>
              <div className="mt-3 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-600 to-indigo-500 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            {/* Step Selector Dots */}
            <div className="flex flex-wrap gap-2">
              {guide.steps.map((s, idx) => {
                const isDone = completedStepIds.includes(s.id);
                const isCurrent = idx === stepIndex;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStepIndex(idx)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                      isCurrent
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                        : isDone
                        ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    {isDone ? <CheckCircle2 className="w-3.5 h-3.5" /> : <span className="font-mono">{idx + 1}</span>}
                    <span className="hidden sm:inline max-w-[140px] truncate">{s.title}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Step Detail Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400">
                    {lang === 'vi'
                      ? `BƯỚC ${stepIndex + 1} / ${guide.steps.length}`
                      : `STEP ${stepIndex + 1} OF ${guide.steps.length}`}
                  </p>
                  <h5 className="mt-1 text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
                    {currentStep.title}
                  </h5>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleStep(currentStep.id)}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border text-xs font-semibold transition cursor-pointer shrink-0 ${
                    completedStepIds.includes(currentStep.id)
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {completedStepIds.includes(currentStep.id) ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      {lang === 'vi' ? 'Đã nắm rõ' : 'Completed'}
                    </>
                  ) : (
                    <>
                      <Circle className="w-4 h-4" />
                      {lang === 'vi' ? 'Đánh dấu xong' : 'Mark done'}
                    </>
                  )}
                </button>
              </div>

              <p className="mt-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {currentStep.detail}
              </p>

              {currentStep.tip && (
                <div className="mt-4 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">{lang === 'vi' ? 'Mẹo nhỏ: ' : 'Tip: '}</span>
                    {currentStep.tip}
                  </div>
                </div>
              )}

              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <SecondaryButton
                  size="sm"
                  disabled={stepIndex === 0}
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Bước trước' : 'Previous'}
                </SecondaryButton>

                {stepIndex < guide.steps.length - 1 ? (
                  <PrimaryButton
                    size="sm"
                    onClick={() => {
                      if (!completedStepIds.includes(currentStep.id)) {
                        onToggleStep(currentStep.id);
                      }
                      setStepIndex((i) => Math.min(guide.steps.length - 1, i + 1));
                    }}
                  >
                    {lang === 'vi' ? 'Đã hiểu, bước tiếp' : 'Got it, next step'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </PrimaryButton>
                ) : (
                  <PrimaryButton
                    size="sm"
                    onClick={() => {
                      if (!completedStepIds.includes(currentStep.id)) {
                        onToggleStep(currentStep.id);
                      }
                      onClose();
                    }}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Hoàn tất & bắt đầu làm' : 'Finish & start working'}
                  </PrimaryButton>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: 5-Step Quick Start Path */}
        {activeTab === 'quickstart' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <Map className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                {lang === 'vi'
                  ? 'Quy trình chuẩn từ lúc tiếp nhận khách hàng đến khi chốt lợi nhuận lô hàng.'
                  : 'The standard workflow from onboarding a customer to approving shipment profit.'}
              </span>
            </div>

            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {quickStart.map((step) => {
                const isDone = completedStepIds.includes(step.id);
                return (
                  <div
                    key={step.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onToggleStep(step.id)}
                        className="mt-0.5 cursor-pointer shrink-0"
                        aria-label={step.title}
                      >
                        {isDone ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Circle className="w-5 h-5 text-slate-300 dark:text-slate-600 hover:text-blue-500" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold ${
                            isDone
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {step.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {step.detail}
                        </p>
                      </div>
                    </div>

                    {step.targetModule && (
                      <SecondaryButton
                        size="sm"
                        onClick={() => {
                          onNavigateModule(step.targetModule!);
                          onClose();
                        }}
                      >
                        {step.actionLabel || (lang === 'vi' ? 'Mở ngay' : 'Open')}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </SecondaryButton>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 3: Logistics Glossary & Shortcuts */}
        {activeTab === 'glossary' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                {lang === 'vi'
                  ? 'Giải nghĩa nhanh các thuật ngữ giao nhận (Logistics) và phím tắt hay dùng.'
                  : 'Plain-language definitions for common freight forwarding terms and shortcuts.'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {glossary.map((item) => (
                <div
                  key={item.term}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                >
                  <p className="text-xs font-mono font-bold text-blue-700 dark:text-blue-400">
                    {item.term}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.meaning}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
};
