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
      <div className={`flex flex-col items-center justify-center gap-4 text-sm font-bold text-body ${overlay
        ? 'fixed inset-0 z-50 bg-black/70 light:bg-canvas/95'
        : 'flex-1 bg-canvas'}`}>
        {this.state.failed ? (
          <p role="alert">無法載入畫面，請確認連線後重新整理。</p>
        ) : (
          <p role="status">載入中…</p>
        )}
        <button type="button" className="rounded-xl bg-tint/10 px-5 py-3" onClick={onClose}>返回</button>
      </div>
    );
    return this.state.failed ? fallback : <Suspense fallback={fallback}>{children}</Suspense>;
  }
}
