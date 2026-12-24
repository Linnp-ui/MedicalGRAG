'use client';

import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import { Sparkles } from 'lucide-react';

// Adapted from React Bits "Thought Line" (reactbits.dev/c/micro/thought-line),
// trimmed to the working state: breathing glyph, shimmering label, live clock.

const STYLE = `
@keyframes thought-line-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
@keyframes thought-line-shimmer { to { background-position: -125% 0; } }
`;

export interface ThoughtLineProps {
  label?: string;
  className?: string;
}

export default function ThoughtLine({ label = '思考中', className = '' }: ThoughtLineProps) {
  const reduce = useReducedMotion();
  const timerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const startedAt = performance.now();
    const tick = () => {
      if (timerRef.current) {
        timerRef.current.textContent = `${((performance.now() - startedAt) / 1000).toFixed(1)}s`;
      }
    };
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, []);

  return (
    <span className={`inline-flex items-center gap-1.5 text-sm ${className}`}>
      <style>{STYLE}</style>
      <Sparkles
        className="w-4 h-4 shrink-0"
        aria-hidden="true"
        style={reduce ? undefined : { animation: 'thought-line-pulse 1.6s cubic-bezier(0.77, 0, 0.175, 1) infinite' }}
      />
      <span
        className="inline-block"
        style={
          reduce
            ? undefined
            : {
                backgroundImage:
                  'linear-gradient(100deg, color-mix(in srgb, currentColor 64%, transparent) 30%, currentColor 50%, color-mix(in srgb, currentColor 64%, transparent) 70%)',
                backgroundSize: '250% 100%',
                backgroundPosition: '125% 0',
                backgroundClip: 'text',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                animation: 'thought-line-shimmer 1.8s linear infinite',
              }
        }
      >
        {label}
      </span>
      <span
        ref={timerRef}
        className="tabular-nums rounded-md bg-slate-100 px-1.5 text-xs leading-[1.65] text-slate-500"
        aria-hidden="true"
      >
        0.0s
      </span>
      <span className="sr-only" role="status">{label}</span>
    </span>
  );
}
