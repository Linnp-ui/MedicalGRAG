'use client';

import React, { useEffect, useRef, useState, type CSSProperties } from 'react';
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
}

const TABS: SidebarTab[] = [
  { id: 'chat', label: '问答对话', icon: MessageSquare },
  { id: 'ingest', label: '知识管理', icon: Database },
  { id: 'graph', label: '图谱可视化', icon: Activity },
  { id: 'retrieval', label: '检索测试', icon: Search },
];

const ICON_COLORS: Record<string, string> = {
  chat: '818cf8',
  ingest: '34d399',
  graph: 'a78bfa',
  retrieval: 'f472b6'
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
  onDeleteConversation
}: LineSidebarProps) {
  const navRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const registerTab = (id: string, el: HTMLButtonElement | null) => {
    tabRefs.current[id] = el;
  };

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const onMove = (e: MouseEvent) => {
      const rect = nav.getBoundingClientRect();
      const x = e.clientX - rect.left;
      let nearest: string | null = null;
      let nearestDist = Infinity;
      TABS.forEach(t => {
        const el = tabRefs.current[t.id];
        if (!el) return;
        const brect = el.getBoundingClientRect();
        const cx = brect.left - rect.left + brect.width / 2;
        const dist = Math.abs(x - cx);
        if (dist < nearestDist) { nearestDist = dist; nearest = t.id; }
      });
      setHovered(nearestDist < 120 ? nearest : null);
    };
    nav.addEventListener('mousemove', onMove);
    nav.addEventListener('mouseleave', () => setHovered(null));
    return () => {
      nav.removeEventListener('mousemove', onMove);
      nav.removeEventListener('mouseleave', () => setHovered(null));
    };
  }, []);

  const activeColor = ICON_COLORS[activeTab] ?? '818cf8';
  const hoveredColor = hovered && ICON_COLORS[hovered] ? ICON_COLORS[hovered] : activeColor;

  return (
    <div className="w-48 bg-slate-900 text-slate-300 flex flex-col h-screen border-r border-slate-800">
      <div className="p-4 flex items-center gap-2 border-b border-slate-800">
        <div className="w-7 h-7 rounded-lg bg-indigo-500/20 flex items-center justify-center shrink-0">
          <Network className="w-4 h-4 text-indigo-400" />
        </div>
        <span className="text-lg font-bold text-white tracking-tight">MedicalGraph</span>
      </div>

      <nav ref={navRef} className="flex-1 px-3 py-4 overflow-y-auto">
        {TABS.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const isHovered = hovered === tab.id;
          const color = isActive || isHovered ? (isActive ? activeColor : hoveredColor) : '9ca3af';
          return (
            <button
              key={tab.id}
              ref={el => registerTab(tab.id, el)}
              onClick={() => setActiveTab(tab.id)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors shrink-0"
              style={{
                backgroundColor: isActive ? 'rgba(99, 102, 241, 0.12)' : 'transparent',
                color: (isActive || isHovered) ? 'white' : 'inherit'
              } as CSSProperties}
            >
              <Icon className={`w-4 h-4 text-${color}`} />
              <motion.span
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              >
                {tab.label}
              </motion.span>
              {isActive && <div className="w-1.5 h-1.5 rounded-full bg-indigo-400" />}
            </button>
          );
        })}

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
              {conversations.map(conv => {
                const isActive = conv.id === activeId;
                return (
                  <div
                    key={conv.id}
                    className={`
                      group flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors cursor-pointer
                      ${isActive ? 'bg-slate-800 text-white' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-300'}
                    `}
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
