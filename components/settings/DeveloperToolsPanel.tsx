import { channel, preview, staging } from '../../channel';
import { useEffect, useRef } from 'react';
import { format } from 'date-fns';
import { Bell, BellRing, MessageSquareText } from 'lucide-react';
import { sectionCyanButtonClassName, sectionPanelClassName } from './SettingsSection';

const environment = preview ? `PR #${channel.slice(3)}` : staging ? 'Staging' : 'Prod';
const buildTime = format(new Date(__BUILD_TIME__), 'yyyy-MM-dd HH:mm:ss');

export default function DeveloperToolsPanel({ onNotify }: { onNotify: (message: string) => void }) {
  const timers = useRef<number[]>([]);

  const cancelSequence = () => {
    timers.current.forEach(id => window.clearTimeout(id));
    timers.current = [];
  };

  useEffect(() => cancelSequence, []);

  const testToast = (message: string) => {
    cancelSequence();
    onNotify(message);
  };

  const testSequence = () => {
    testToast('連續測試：第一則');
    const repeat = () => onNotify('連續測試：重複訊息');
    timers.current = [
      window.setTimeout(repeat, 300),
      window.setTimeout(repeat, 600),
      // Target the midpoint of the 200 ms exit after the last 1800 ms hold.
      window.setTimeout(() => onNotify('連續測試：最後一則'), 600 + 1800 + 100),
    ];
  };

  return (
    <>
      <section className={sectionPanelClassName}>
        <h2 className="font-black text-white">建置資訊</h2>
        <div className="mt-2 space-y-1 text-sm text-slate-300 select-text">
          <p>建置環境 <code>{environment}</code></p>
          <p>App 版本 <code>v{__APP_VERSION__}</code></p>
          <p>Git 提交 <code>{__BUILD_COMMIT__}</code></p>
          <p>建置時間（本地時間）<br /><time dateTime={__BUILD_TIME__}>{buildTime}</time></p>
        </div>
      </section>
      <section className={sectionPanelClassName}>
        <h2 className="font-black text-white">Toast 測試</h2>
        <p className="mt-1 text-sm text-slate-300">只顯示通知，不會變更資料或同步。</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <button type="button" className={sectionCyanButtonClassName} onClick={() => testToast('短訊息測試')}>
            <Bell size={16} />短訊息
          </button>
          <button type="button" className={sectionCyanButtonClassName} onClick={() => testToast('這是一則長訊息測試，請觀察通知是否自動換行、最多顯示兩行，超過兩行的文字是否會截斷，以及通知是否比短訊息停留得更久。')}>
            <MessageSquareText size={16} />長訊息
          </button>
          <button type="button" className={sectionCyanButtonClassName} onClick={testSequence}>
            <BellRing size={16} />連續通知
          </button>
        </div>
      </section>
    </>
  );
}
