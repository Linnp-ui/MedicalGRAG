'use client';

import { useRef, useState, useCallback, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  MessageSquare,
  Database,
  Network,
  Activity,
  Search,
  Plus,
  Trash2,
  RefreshCw
} from 'lucide-react';
import './LineSidebar.css';

interface SidebarTab {
  id: string;
  label: string;
  icon: React.ElementType;
}

export interface LineSidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  health: { status: string; neo4j_connected: boolean; version: string } | null;
  isCheckingHealth: boolean;
  conversations: Array<{ id: string; title: string }>;
  activeId: string | null;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  username?: string | null;
  onLogout?: () => void;
}

const TABS: SidebarTab[] = [
  { id: 'chat', label: '问答对话', icon: MessageSquare },
  { id: 'ingest', label: '知识管理', icon: Database },
  { id: 'graph', label: '图谱可视化', icon: Activity },
  { id: 'retrieval', label: '检索测试', icon: Search },
];

const FALLOFF: Record<string, (p: number) => number> = {
  linear: (p) => p,
  smooth: (p) => p * p * (3 - 2 * p),
  sharp: (p) => p * p * p,
};

export default function LineSidebar({
  activeTab,
  setActiveTab,
  health,
  isCheckingHealth,
  conversations,
  activeId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  username,
  onLogout
}: LineSidebarProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef<Array<HTMLLIElement | null>>([]);
  const targetsRef = useRef<number[]>([]);
  const currentRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef(0);
  const activeIndex = Math.max(0, TABS.findIndex((t) => t.id === activeTab));
  const activeRef = useRef(activeIndex);
  activeRef.current = activeIndex;

  const runFrame = useCallback((now: number) => {
    const dt = Math.min((now - lastRef.current) / 1000, 0.05);
    lastRef.current = now;
    const k = 1 - Math.exp(-dt / 0.1); // smoothing 100ms
    let moving = false;
    for (let i = 0; i < itemRefs.current.length; i++) {
      const el = itemRefs.current[i];
      if (!el) continue;
      const target = Math.max(targetsRef.current[i] || 0, activeRef.current === i ? 1 : 0);
      const cur = currentRef.current[i] || 0;
      const next = cur + (target - cur) * k;
      const settled = Math.abs(target - next) < 0.0015;
      const value = settled ? target : next;
      currentRef.current[i] = value;
      el.style.setProperty('--effect', value.toFixed(4));
      if (!settled) moving = true;
    }
    rafRef.current = moving ? requestAnimationFrame(runFrame) : null;
  }, []);

  const startLoop = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    lastRef.current = performance.now();
    rafRef.current = requestAnimationFrame(runFrame);
  }, [runFrame]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    const list = listRef.current;
    if (!list) return;
    const rect = list.getBoundingClientRect();
    const pointerY = e.clientY - rect.top;
    const ease = FALLOFF.smooth;
    for (let i = 0; i < itemRefs.current.length; i++) {
      const el = itemRefs.current[i];
      if (!el) continue;
      const center = el.offsetTop + el.offsetHeight / 2;
      const distance = Math.abs(pointerY - center);
      targetsRef.current[i] = ease(Math.max(0, 1 - distance / 110));
    }
    startLoop();
  }, [startLoop]);

  const handlePointerLeave = useCallback(() => {
    targetsRef.current = targetsRef.current.map(() => 0);
    startLoop();
  }, [startLoop]);

  useEffect(() => { startLoop(); }, [activeIndex, startLoop]);
  useEffect(() => () => { if (rafRef.current != null) cancelAnimationFrame(rafRef.current); }, []);

  return (
    <div className="w-48 bg-slate-900 text-slate-300 flex flex-col h-screen border-r border-slate-800">
      <div className="p-4 flex items-center gap-2 border-b border-slate-800">
        <div className="w-7 h-7 rounded-lg bg-indigo-500/20 flex items-center justify-center shrink-0">
          <Network className="w-4 h-4 text-indigo-400" />
        </div>
        <span className="text-lg font-bold text-white tracking-tight">MedicalGraph</span>
      </div>

      <nav className="flex-1 px-3 py-4 overflow-y-auto">
        <div className="line-sidebar-nav line-sidebar-nav--markers line-sidebar-nav--scale-tick">
          <ul ref={listRef} className="line-sidebar-nav__list" onPointerMove={handlePointerMove} onPointerLeave={handlePointerLeave}>
            {TABS.map((tab, index) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <li
                  key={tab.id}
                  ref={(el) => { itemRefs.current[index] = el; }}
                  className="line-sidebar-nav__item"
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span className="line-sidebar-nav__marker" aria-hidden="true" />
                  <span className="line-sidebar-nav__label">
                    <Icon className="line-sidebar-nav__icon" />
                    <span>{tab.label}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {activeTab === 'chat' && (
          <div className="mt-6 pt-4 border-t border-slate-800">
            <div className="flex items-center justify-between px-3 mb-2">
              <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">对话历史</span>
              <button
                onClick={onNewConversation}
                className="p-1 text-slate-500 hover:text-indigo-400 transition-colors"
                title="新对话"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-0.5">
              {conversations.map((conv) => {
                const isConvActive = conv.id === activeId;
                return (
                  <div
                    key={conv.id}
                    className={`group flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors cursor-pointer ${isConvActive ? 'bg-slate-800 text-white' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-300'}`}
                    onClick={() => onSelectConversation(conv.id)}
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate flex-1 text-xs">{conv.title}</span>
                    <button
                      onClick={(e) => { e.stopPropagation(); onDeleteConversation(conv.id); }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-500 hover:text-rose-400 transition-all"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      <div className="p-4 border-t border-slate-800 bg-slate-900/50 flex-shrink-0">
        {/* User section */}
        {username && (
          <div className="flex items-center justify-between px-3 py-2 bg-slate-800/50 rounded-lg mb-3">
            <span className="text-xs text-slate-300 font-medium truncate">{username}</span>
            {onLogout && (
              <button
                onClick={onLogout}
                className="text-[10px] text-slate-400 hover:text-rose-400 transition px-2 py-0.5 rounded"
              >
                退出
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            {isCheckingHealth ? (
              <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }} className="w-3 h-3 text-slate-500">
                <RefreshCw className="w-3 h-3" />
              </motion.div>
            ) : (
              <div className={`w-2 h-2 rounded-full ${health?.status === 'healthy' ? 'bg-emerald-500' : 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.5)]'}`} />
            )}
            <span className="text-slate-400 font-medium">
              {isCheckingHealth ? '检查中...' : (health?.status === 'healthy' ? '系统在线' : '系统离线')}
            </span>
          </div>
          {health?.version && <span className="text-slate-500 font-mono">v{health.version}</span>}
        </div>
        {health?.status === 'healthy' && (
          <div className="mt-2 text-[10px] text-slate-500 flex items-center gap-1.5">
            <Database className="w-3 h-3" />
            Neo4j: {health.neo4j_connected ? <span className="text-emerald-400">已连接</span> : <span className="text-rose-400">未连接</span>}
          </div>
        )}
      </div>
    </div>
  );
}
