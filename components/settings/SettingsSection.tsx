import React from 'react';

interface SettingsSectionProps {
  children: React.ReactNode;
}

const SettingsSection: React.FC<SettingsSectionProps> = ({
  children,
}) => {
  return <div className="space-y-4">{children}</div>;
};

export const sectionPanelClassName = 'rounded-[28px] border border-edge/8 bg-tint/[0.045] p-5 shadow-[0_18px_50px_rgba(0,0,0,0.24)] backdrop-blur-sm sm:p-6';
export const sectionLabelClassName = 'text-[11px] font-black uppercase tracking-[0.18em] text-note';
export const sectionInputClassName = 'w-full rounded-2xl border border-edge/10 bg-inset px-3 py-3 text-sm font-medium text-heading outline-none transition-colors placeholder:text-slate-600 light:placeholder:text-muted focus:border-cyan-400/40';
export const sectionSelectClassName = 'rounded-2xl border border-edge/10 bg-inset px-3 py-3 text-sm font-bold text-heading outline-none transition-colors focus:border-cyan-400/40';
export const sectionButtonBaseClassName = 'inline-flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-black transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100';
export const sectionSecondaryButtonClassName = `${sectionButtonBaseClassName} border-edge/10 bg-tint/5 text-strong hover:bg-tint/10`;
export const sectionCyanButtonClassName = `${sectionButtonBaseClassName} border-cyan-400/25 bg-cyan-500/15 text-link hover:bg-cyan-500/20`;
export const sectionEmeraldButtonClassName = `${sectionButtonBaseClassName} border-emerald-400/25 bg-emerald-500/15 text-success hover:bg-emerald-500/20`;
export const sectionAmberButtonClassName = `${sectionButtonBaseClassName} border-amber-400/25 bg-amber-500/15 text-caution hover:bg-amber-500/20`;
export const sectionRedButtonClassName = `${sectionButtonBaseClassName} border-red-400/25 bg-red-500/15 text-red-200 light:text-danger hover:bg-red-500/20`;
export const sectionInfoCardClassName = 'rounded-2xl border border-edge/10 bg-tint/5 px-4 py-3 text-xs leading-relaxed text-detail';

export default SettingsSection;
