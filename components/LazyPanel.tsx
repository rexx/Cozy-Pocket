import React, { Suspense } from 'react';

interface LazyPanelProps {
  children: React.ReactNode;
  overlay?: boolean;
  onClose: () => void;
}

export default class LazyPanel extends React.Component<LazyPanelProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, overlay, onClose } = this.props;
    const fallback = (
      <div className={`flex flex-col items-center justify-center gap-4 text-sm font-bold text-slate-200 ${overlay
        ? 'fixed inset-0 z-50 bg-black/70'
        : 'flex-1 bg-[#1a1c2c]'}`}>
        {this.state.failed ? (
          <p role="alert">無法載入畫面，請確認連線後重新整理。</p>
        ) : (
          <p role="status">載入中…</p>
        )}
        <button type="button" className="rounded-xl bg-white/10 px-5 py-3" onClick={onClose}>返回</button>
      </div>
    );
    return this.state.failed ? fallback : <Suspense fallback={fallback}>{children}</Suspense>;
  }
}
