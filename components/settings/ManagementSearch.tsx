import React, { useLayoutEffect, useRef } from 'react';
import { ChevronUp, Search, X } from 'lucide-react';

interface Props {
  label: string;
  query: string | null;
  onChange: (query: string | null) => void;
  disabled: boolean;
  children: React.ReactNode;
}

// null is collapsed. Keep this state in the list so detail navigation preserves it.
export default function ManagementSearch({ label, query, onChange, disabled, children }: Props) {
  const toggle = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const expanded = query !== null;
  const focusOnOpen = useRef(false);
  useLayoutEffect(() => {
    if (expanded && focusOnOpen.current) input.current?.focus();
    focusOnOpen.current = false;
  }, [expanded]);

  const close = () => {
    onChange(null);
    toggle.current?.focus();
  };

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        {children}
        <button
          ref={toggle}
          type="button"
          aria-label={expanded ? `收合${label}搜尋` : `搜尋${label}`}
          aria-expanded={expanded}
          disabled={disabled}
          onClick={() => {
            if (expanded) return close();
            focusOnOpen.current = true;
            onChange('');
          }}
          className="-mt-4 -mb-3 flex size-11 shrink-0 items-center justify-center rounded-full text-cyan-200 hover:bg-white/10 disabled:opacity-40"
        >
          {expanded ? <ChevronUp size={19} /> : <Search size={19} />}
        </button>
      </div>
      {expanded && (
        <div className="relative mt-3">
          <input
            ref={input}
            type="text"
            inputMode="search"
            aria-label={`搜尋${label}`}
            placeholder={`搜尋${label}`}
            value={query}
            disabled={disabled}
            onChange={event => onChange(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) close();
            }}
            className="w-full rounded-2xl border border-white/10 bg-[#0f1321] py-3 pl-3 pr-12 text-base text-white outline-none focus:border-cyan-400/60"
          />
          {query && (
            <button
              type="button"
              aria-label={`清除${label}搜尋`}
              disabled={disabled}
              onClick={() => { onChange(''); input.current?.focus(); }}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-300"
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}
    </>
  );
}
