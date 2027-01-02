import React, { Suspense } from 'react';
import { ArrowLeft, LoaderCircle } from 'lucide-react';
import HeaderBar from './HeaderBar';

interface LazyPanelProps {
  children: React.ReactNode;
  overlay?: boolean;
  showBack?: boolean;
  onClose: () => void;
}

export default class LazyPanel extends React.Component<LazyPanelProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, overlay, showBack = true, onClose } = this.props;
    const fallback = (
      <div className={`flex flex-col bg-canvas text-sm font-bold text-body ${overlay
        ? 'fixed inset-0 z-50'
        : 'flex-1'}`}>
        {showBack && (
          <HeaderBar className="flex flex-none items-center border-b border-white/5 bg-[#1a1c2c] px-4 pb-4 pt-0">
            <button type="button" aria-label="返回" className="min-h-11 min-w-11 p-2 text-gray-400 active:scale-90 transition-transform" onClick={onClose}>
              <ArrowLeft size={26} aria-hidden="true" />
            </button>
          </HeaderBar>
        )}
        <div className="flex flex-1 items-center justify-center px-5 text-center">
          {this.state.failed ? (
            <p role="alert">無法載入畫面，請確認連線後重新整理。</p>
          ) : (
            <div role="status">
              <LoaderCircle size={96} strokeWidth={1} className="text-cyan-400 light:text-action motion-safe:animate-spin" aria-hidden="true" />
              <span className="sr-only">載入中…</span>
            </div>
          )}
        </div>
      </div>
    );
    return this.state.failed ? fallback : <Suspense fallback={fallback}>{children}</Suspense>;
  }
}
