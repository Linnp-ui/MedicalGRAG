'use client';

import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Send, Paperclip, X } from 'lucide-react';

export interface PromptBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string, files?: File[]) => void;
  disabled?: boolean;
  placeholder?: string;
}

export default function PromptBar({
  value,
  onChange,
  onSubmit,
  disabled = false,
  placeholder = '输入关于医疗知识的问题... (Enter 发送，Shift+Enter 换行)'
}: PromptBarProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState(1);
  const [files, setFiles] = useState<File[]>([]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange(e.target.value);
    const ta = e.target;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
    setRows(Math.min(Math.ceil(ta.scrollHeight / 20), 8));
  };

  const submit = () => {
    if (!value.trim() || disabled) return;
    onSubmit(value, files.length ? files : undefined);
    setFiles([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submit();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    if (picked.length) setFiles(prev => [...prev, ...picked]);
    e.target.value = '';
  };

  return (
    <div className="p-4 bg-white border-t border-slate-200">
      <form onSubmit={handleSubmit} className="max-w-4xl mx-auto">
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {files.map((file, idx) => (
              <span
                key={`${file.name}-${idx}`}
                className="inline-flex items-center gap-1 px-2 py-1 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-md text-xs"
              >
                <Paperclip className="w-3 h-3" />
                {file.name}
                <button
                  type="button"
                  onClick={() => setFiles(prev => prev.filter((_, i) => i !== idx))}
                  className="text-indigo-400 hover:text-indigo-700"
                  title="移除附件"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="relative">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            multiple
            accept=".txt,.md,.csv,.tsv,.json,.xml,.log"
            className="hidden"
          />
          <textarea
            ref={textareaRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            rows={rows}
            maxLength={2000}
            className="block w-full pl-4 pr-24 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all text-sm resize-none overflow-hidden"
            disabled={disabled}
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
            <button
              type="button"
              title="添加附件"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
              className="p-1.5 text-slate-400 hover:text-indigo-600 disabled:opacity-40 transition-colors shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <button
              type="submit"
              disabled={!value.trim() || disabled}
              className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-40 disabled:hover:bg-indigo-600 transition-all shrink-0"
            >
              <motion.div
                initial={false}
                animate={disabled || !value.trim() ? {} : { scale: [1, 1.05, 1] }}
                transition={{ repeat: disabled || !value.trim() ? 0 : Infinity, repeatType: 'mirror', duration: 2 }}
              >
                <Send className="w-4 h-4" />
              </motion.div>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
