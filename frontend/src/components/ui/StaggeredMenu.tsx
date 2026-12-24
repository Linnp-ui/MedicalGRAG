'use client';

import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { GitBranch, ExternalLink, Copy } from 'lucide-react';

interface StaggeredMenuItem {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  variant?: 'default' | 'danger';
}

interface StaggeredMenuProps {
  x: number;
  y: number;
  nodeId: string;
  nodeName: string;
  nodeLabel: string;
  items?: StaggeredMenuItem[];
  onShowRelations: (nodeId: string) => void;
  onClose: () => void;
}

const DEFAULT_ITEMS: StaggeredMenuItem[] = [
  {
    label: '展示相关联系',
    icon: <GitBranch className="w-4 h-4" />,
    onClick: () => {}
  },
  {
    label: '查看详情',
    icon: <ExternalLink className="w-4 h-4" />,
    onClick: () => {}
  },
  {
    label: '复制节点 ID',
    icon: <Copy className="w-4 h-4" />,
    onClick: () => {}
  }
];

export function StaggeredMenu({
  x,
  y,
  nodeId,
  nodeName,
  nodeLabel,
  items = DEFAULT_ITEMS,
  onShowRelations,
  onClose
}: StaggeredMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  const boundItems = items.map(item => ({
    ...item,
    onClick: () => {
      item.onClick();
      if (item.label === '展示相关联系') onShowRelations(nodeId);
      onClose();
    }
  }));

  return (
    <AnimatePresence>
      {true && (
        <motion.div
          ref={menuRef}
          initial={{ opacity: 0, y: -8, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.95 }}
          className="fixed bg-white rounded-lg shadow-xl border border-gray-200 py-2 min-w-[200px] z-50"
          style={{
            left: `${Math.min(x, window.innerWidth - 210)}px`,
            top: `${Math.min(y, window.innerHeight - 240)}px`
          }}
        >
          <div className="px-3 py-2 border-b border-gray-100">
            <div className="font-medium text-gray-900 text-sm truncate max-w-[220px]">{nodeName}</div>
            <div className="text-xs text-gray-500 flex items-center gap-1 mt-1">
              <span className="px-1.5 py-0.5 bg-indigo-50 text-indigo-600 rounded text-xs">{nodeLabel}</span>
            </div>
          </div>
          <div className="py-1">
            {boundItems.map((item, index) => (
              <motion.button
                key={index}
                onClick={item.onClick}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.06, type: 'spring', stiffness: 400, damping: 25 }}
                whileHover={{ backgroundColor: item.variant === 'danger' ? '#fef2f2' : '#f9fafb' }}
                className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 transition-colors ${
                  item.variant === 'danger'
                    ? 'text-rose-600 hover:bg-rose-50'
                    : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                {item.icon}
                <span className="flex-1">{item.label}</span>
              </motion.button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
