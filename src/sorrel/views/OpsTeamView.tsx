import React, { useMemo, useState } from 'react';
import { Send, Anchor, ShieldCheck, Globe2 } from 'lucide-react';
import type { OpsMessage, OpsThread } from '../../types/freight';

interface OpsTeamViewProps {
  threads: OpsThread[];
  messages: OpsMessage[];
  onSendMessage: (threadId: string, body: string) => void;
}

const ROLE_ICON: Record<OpsThread['role'], React.ComponentType<{ className?: string }>> = {
  carrier_desk: Anchor,
  customs_broker: ShieldCheck,
  overseas_agent: Globe2,
};

export const OpsTeamView: React.FC<OpsTeamViewProps> = ({
  threads,
  messages,
  onSendMessage,
}) => {
  const [activeThreadId, setActiveThreadId] = useState<string>(threads[0]?.id ?? '');
  const [draft, setDraft] = useState('');

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0],
    [threads, activeThreadId]
  );

  const threadMessages = useMemo(
    () => messages.filter((m) => m.threadId === activeThread?.id),
    [messages, activeThread]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !draft.trim()) return;
    onSendMessage(activeThread.id, draft.trim());
    setDraft('');
  };

  if (!activeThread) return null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#111315] dark:text-white">
          Ops Team Desk
        </h1>
        <p className="text-[13px] text-[#6B7280] dark:text-zinc-400 mt-1">
          Direct split-pane channels with carrier desks, customs brokers, and overseas switch agents.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-[18px] border border-[#E5E7EB] dark:border-white/[0.08] bg-white dark:bg-[#1A1D22] overflow-hidden min-h-[540px] shadow-[0_1px_2px_rgba(17,19,21,0.03)]">
        {/* Left Thread List */}
        <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#E5E7EB] dark:border-white/[0.08] bg-[#F9FAFB]/70 dark:bg-[#14171B]/80 flex flex-col">
          <div className="px-4 py-3.5 border-b border-[#E5E7EB] dark:border-white/[0.07] text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6B7280] dark:text-zinc-400">
            Active Desks ({threads.length})
          </div>
          <div className="divide-y divide-[#E5E7EB]/80 dark:divide-white/[0.06] flex-1">
            {threads.map((thread) => {
              const Icon = ROLE_ICON[thread.role];
              const isActive = thread.id === activeThread.id;
              const lastMsg = [...messages]
                .reverse()
                .find((m) => m.threadId === thread.id);

              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => setActiveThreadId(thread.id)}
                  className={[
                    'w-full text-left p-4 transition-colors relative',
                    isActive
                      ? 'bg-white dark:bg-[#1A1D22] shadow-[inset_3px_0_0_#C45D3E]'
                      : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.04]',
                  ].join(' ')}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={[
                        'w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0',
                        isActive
                          ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315]'
                          : 'bg-black/[0.05] dark:bg-white/[0.07] text-[#4B5563] dark:text-zinc-300',
                      ].join(' ')}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[#111315] dark:text-white truncate">
                          {thread.name}
                        </span>
                        {thread.online && (
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] text-[#6B7280] dark:text-zinc-400 truncate mt-0.5">
                        {thread.org}
                      </div>
                      {lastMsg && (
                        <p className="text-[11.5px] text-[#6B7280] dark:text-zinc-400 truncate mt-1.5">
                          <strong className="font-medium text-[#374151] dark:text-zinc-300">
                            {lastMsg.senderSide === 'me' ? 'You: ' : ''}
                          </strong>
                          {lastMsg.body}
                        </p>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Chat Pane */}
        <section className="lg:col-span-8 flex flex-col min-h-[420px]">
          <div className="px-5 py-3.5 border-b border-[#E5E7EB] dark:border-white/[0.08] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14.5px] font-semibold text-[#111315] dark:text-white truncate">
                {activeThread.name}
              </div>
              <div className="text-[11.5px] text-[#6B7280] dark:text-zinc-400 truncate">
                {activeThread.subtitle}
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Desk Online
            </span>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 p-5 space-y-3.5 overflow-y-auto max-h-[380px] bg-[#F6F7F9]/50 dark:bg-[#111315]/40">
            {threadMessages.map((msg) => {
              const isMe = msg.senderSide === 'me';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 text-[10.5px] text-[#6B7280] dark:text-zinc-400 mb-1 tabular-nums">
                    <span className="font-medium">{msg.senderName}</span>
                    <span>{msg.timestamp}</span>
                    {msg.bookingRef && (
                      <span className="px-1.5 py-0.2 rounded bg-black/[0.06] dark:bg-white/[0.08] font-medium">
                        {msg.bookingRef}
                      </span>
                    )}
                  </div>
                  <div
                    className={[
                      'max-w-[82%] px-3.5 py-2.5 rounded-[13px] text-[13px] leading-relaxed',
                      isMe
                        ? 'bg-[#111315] text-white dark:bg-[#C45D3E] dark:text-white rounded-br-[4px]'
                        : 'bg-white dark:bg-[#1E2228] text-[#111315] dark:text-zinc-100 border border-[#E5E7EB] dark:border-white/[0.08] rounded-bl-[4px]',
                    ].join(' ')}
                  >
                    {msg.body}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick-Reply Chips + Composer */}
          <div className="p-4 border-t border-[#E5E7EB] dark:border-white/[0.08] bg-white dark:bg-[#1A1D22] space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {activeThread.quickReplies.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => onSendMessage(activeThread.id, chip)}
                  className="px-2.5 py-1 rounded-full border border-[#E5E7EB] dark:border-white/10 bg-[#F6F7F9] dark:bg-[#111315] hover:border-[#C45D3E] hover:text-[#C45D3E] text-[11.5px] text-[#374151] dark:text-zinc-300 transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`Message ${activeThread.name}...`}
                className="flex-1 h-10 px-3.5 rounded-[11px] border border-[#E5E7EB] dark:border-white/10 bg-[#F9FAFB] dark:bg-[#111315] text-[13px] text-[#111315] dark:text-white placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#C45D3E]/40"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                className="h-10 px-4 rounded-[11px] bg-[#C45D3E] hover:bg-[#B25033] disabled:opacity-45 text-white text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
};
