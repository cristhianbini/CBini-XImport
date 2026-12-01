import { useEffect, type ReactNode } from 'react';
export { cn } from '../lib/cn';
import { cn } from '../lib/cn';

export function HeaderBar({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-1 pb-5 mb-6 border-b border-[color:var(--color-line)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold tracking-tight text-[color:var(--color-text)] x-break">{title}</h1>
          {subtitle && <p className="text-[12.5px] text-[color:var(--color-text-muted)] mt-1 x-break">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </header>
  );
}

export function Panel({ children, className, padding = 'lg' }: { children: ReactNode; className?: string; padding?: 'lg' | 'md' | 'sm' | 'none' }) {
  const pad = padding === 'lg' ? 'p-6' : padding === 'md' ? 'p-5' : padding === 'sm' ? 'p-3' : '';
  return <section className={cn('x-card', pad, className)}>{children}</section>;
}

export function Chip({ children, tone = 'muted', className, title }: { children: ReactNode; tone?: 'muted' | 'ok' | 'warn' | 'bad' | 'info' | 'brand'; className?: string; title?: string }) {
  const toneClass = tone === 'ok' ? 'x-chip-ok' : tone === 'warn' ? 'x-chip-warn' : tone === 'bad' ? 'x-chip-bad' : tone === 'info' ? 'x-chip-info' : tone === 'brand' ? 'x-chip-brand' : '';
  return <span className={cn('x-chip', toneClass, className)} title={title}>{children}</span>;
}

export function Button({
  children, onClick, type = 'button', disabled, loading, variant = 'default', icon: Icon, className,
}: {
  children: ReactNode; onClick?: () => void; type?: 'button' | 'submit'; disabled?: boolean; loading?: boolean;
  variant?: 'default' | 'primary' | 'ghost' | 'danger'; icon?: React.ComponentType<{ size?: number; className?: string }>;
  className?: string;
}) {
  const v = variant === 'primary' ? 'x-btn-primary' : variant === 'ghost' ? 'x-btn-ghost' : variant === 'danger' ? 'x-btn-danger' : '';
  return (
    <button type={type} onClick={onClick} disabled={disabled || loading} className={cn('x-btn', v, className)}>
      {loading ? <span className="x-skeleton w-3 h-3 rounded-full inline-block" /> : Icon && <Icon size={14} />}
      {children}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px]">
      <span className="font-medium text-[color:var(--color-text-muted)] text-[12px] tracking-wide uppercase">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-[color:var(--color-text-subtle)] leading-snug">{hint}</span>}
    </label>
  );
}

export function TextInput({
  value, onChange, placeholder, type = 'text', disabled, autoFocus,
}: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; disabled?: boolean; autoFocus?: boolean }) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      className="x-input"
    />
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <div className="flex items-start gap-2 px-3 py-2 rounded-md text-[12px] border border-[color-mix(in_oklab,var(--color-bad)_35%,var(--color-line))] bg-[color-mix(in_oklab,var(--color-bad)_10%,var(--color-surface-2))] text-[#fca5a5]">
      <span className="mt-0.5 inline-block w-1.5 h-1.5 rounded-full bg-[color:var(--color-bad)]" />
      <span>{children}</span>
    </div>
  );
}

export function LoadingDots({ label = 'Carregando' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-[12px] text-[color:var(--color-text-muted)]">
      <span className="x-skeleton w-2 h-2 rounded-full inline-block" />
      <span>{label}…</span>
    </div>
  );
}

export function EmptyState({ title, description, icon: Icon, children }: { title: string; description?: string; icon?: React.ComponentType<{ size?: number; className?: string }>; children?: ReactNode }) {
  return (
    <div className="x-card p-10 flex flex-col items-center text-center gap-3">
      {Icon && <Icon size={28} className="text-[color:var(--color-text-subtle)]" />}
      <h3 className="text-[14px] font-semibold">{title}</h3>
      {description && <p className="text-[12px] text-[color:var(--color-text-muted)] max-w-md">{description}</p>}
      {children}
    </div>
  );
}

export function Stat({ label, value, sub, tone, icon: Icon, color }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'brand'; icon?: React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>; color?: string }) {
  return (
    <div className={cn('x-panel p-4 flex flex-col gap-1 min-w-0', tone === 'brand' && 'border-[color-mix(in_oklab,var(--color-brand)_30%,var(--color-line))]')}>
      <span className="text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--color-text-subtle)] font-semibold flex items-center gap-1.5">{Icon && <Icon size={12} style={{ color: color ?? 'var(--color-text-subtle)' }} />}{label}</span>
      <span className="text-[18px] font-semibold tabular-nums">{value}</span>
      {sub && <span className="text-[11px] text-[color:var(--color-text-muted)]">{sub}</span>}
    </div>
  );
}

/** Barra horizontal empilhada. Valores reais; nada de animação simulando progresso. */
export function Meter({ parts, label }: { parts: { value: number; color: string; title?: string }[]; label?: string }) {
  const total = parts.reduce((n, p) => n + Math.max(0, p.value), 0);
  return (
    <div className="x-meter" role="img" aria-label={label}>
      {total > 0 && parts.map((p, i) => <span key={i} title={p.title} style={{ width: `${(Math.max(0, p.value) / total) * 100}%`, background: p.color }} />)}
    </div>
  );
}

export function Modal({ title, children, onClose, actions }: { title: string; children: ReactNode; onClose: () => void; actions?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="x-backdrop" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="x-card w-full max-w-[560px] p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-[16px] font-semibold mb-3">{title}</h2>
        <div className="text-[13px] text-[color:var(--color-text-muted)] leading-relaxed">{children}</div>
        {actions && <div className="flex flex-wrap justify-end gap-2 mt-5">{actions}</div>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-[color:var(--color-line)] mb-5 overflow-x-auto">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} className="x-tab" onClick={() => onChange(t.id)}>
          {t.label}{t.count !== undefined && <span className="ml-1.5 text-[11px] text-[color:var(--color-text-subtle)]">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export const SEVERITY_COLOR: Record<string, string> = { critical: '#ff4d5e', high: '#e3444a', medium: '#d6a700', low: '#5b95e0', info: '#8a93a3' };
export const SEVERITY_LABEL: Record<string, string> = { critical: 'crítico', high: 'alto', medium: 'médio', low: 'baixo', info: 'info' };

export function SeverityBar({ counts }: { counts: Record<string, number> }) {
  const keys = ['critical', 'high', 'medium', 'low', 'info'];
  const total = keys.reduce((n, k) => n + (counts[k] ?? 0), 0);
  if (!total) return <span className="text-[11px] text-[color:var(--color-text-subtle)]">sem achados</span>;
  return (
    <div className="flex items-center gap-2 min-w-[120px]">
      <div className="flex-1"><Meter label="Achados por severidade" parts={keys.map((k) => ({ value: counts[k] ?? 0, color: SEVERITY_COLOR[k], title: `${SEVERITY_LABEL[k]}: ${counts[k] ?? 0}` }))} /></div>
      <span className="text-[11px] tabular-nums text-[color:var(--color-text-muted)]">{total}</span>
    </div>
  );
}
