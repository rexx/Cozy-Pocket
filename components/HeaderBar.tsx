import type { PropsWithChildren } from 'react';
import { channel, staging } from '../channel';

type HeaderBarProps = PropsWithChildren<{ className: string; calendar?: boolean }>;

export default function HeaderBar({ className, calendar, children }: HeaderBarProps) {
  if (!channel) return <div className={calendar ? `${className} calendar-header` : className}>{children}</div>;

  return (
    <div
      className={`${className} channel-header`}
      data-channel={channel}
      data-calendar={calendar}
    >
      {children}
      <span className="pointer-events-none absolute inset-x-0 text-center text-[9px] font-bold leading-[10px] tracking-widest">
        {staging ? 'STAGING' : `PR #${channel.slice(3)}`}
      </span>
    </div>
  );
}
