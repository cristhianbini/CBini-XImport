import { LayoutGrid, Upload, FolderGit2, Stethoscope, Route, FileText, Settings, X, ShieldCheck, LogOut, Bot, HeartHandshake } from 'lucide-react';
import { useAuth } from './AuthGate';
import type { HealthData } from '../../../api/contract.ts';
import { cn } from '../lib/cn';
import { bytes } from '../lib/format';
import { Meter } from './ui';

export type NavKey = 'overview' | 'import' | 'projects' | 'diagnostics' | 'migrations' | 'engineering' | 'reports' | 'settings' | 'freevalue';

type IconT = React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>;
const items: { key: NavKey; label: string; icon: IconT; color: string; hint: string }[] = [
  { key: 'overview', label: 'Visão geral', icon: LayoutGrid, color: 'var(--color-cat-7)', hint: 'Indicadores reais do XImport' },
  { key: 'import', label: 'Importar', icon: Upload, color: 'var(--color-cat-1)', hint: 'Importar pelo GitHub ou ZIP' },
  { key: 'projects', label: 'Projetos', icon: FolderGit2, color: 'var(--color-cat-2)', hint: 'Projetos, versões e histórico' },
  { key: 'diagnostics', label: 'Diagnósticos', icon: Stethoscope, color: 'var(--color-cat-3)', hint: 'Capacidades e arquitetura detectadas' },
  { key: 'migrations', label: 'Migrações', icon: Route, color: 'var(--color-cat-4)', hint: 'Planos para infraestrutura própria' },
  { key: 'engineering', label: 'Engenharia IA', icon: Bot, color: 'var(--color-cat-8)', hint: 'Central de Engenharia: agentes, missões, aprovações' },
  { key: 'reports', label: 'Relatórios', icon: FileText, color: 'var(--color-cat-5)', hint: 'Relatórios técnicos em Markdown' },
  { key: 'settings', label: 'Configurações', icon: Settings, color: 'var(--color-cat-6)', hint: 'Limites, conta, armazenamento e proteções' },
];
/** Área institucional separada das ferramentas de trabalho (abaixo de Configurações). */
const footerItems: typeof items = [
  { key: 'freevalue', label: 'FreeValue', icon: HeartHandshake, color: 'var(--color-brand)', hint: 'Sobre, licença Apache 2.0 e filosofia FreeValue' },
];

export function Logo({ size = 36 }: { size?: number }) {
  // Marca do XImport: seta de importação entrando num servidor próprio (vermelho CBini + prata).
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="10" fill="#c8102e" />
      <rect x="9" y="22" width="22" height="9" rx="2.5" fill="none" stroke="#fff" strokeWidth="2.4" />
      <circle cx="14" cy="26.5" r="1.4" fill="#fff" />
      <path d="M20 7v11m0 0-4.5-4.5M20 18l4.5-4.5" fill="none" stroke="#e6e8eb" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Sidebar({ active, onChange, health, open, onClose }: { active: NavKey; onChange: (key: NavKey) => void; health: HealthData | null; open: boolean; onClose: () => void }) {
  const auth = useAuth();
  const st = health?.storage;
  const used = st ? st.usedBytes : 0;
  return (
    <>
      {open && <div className="fixed inset-0 bg-black/60 z-30 lg:hidden" onClick={onClose} aria-hidden="true" />}
      <aside className={cn('w-[248px] shrink-0 border-r border-[color:var(--color-line)] bg-[color:var(--color-surface)] flex flex-col z-40',
        'fixed inset-y-0 left-0 transition-transform lg:static lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="px-5 pt-6 pb-6 flex items-center gap-3 select-none">
          <Logo />
          <div className="flex flex-col leading-tight min-w-0">
            <span className="text-[14.5px] font-semibold tracking-tight">CBini XImport</span>
            <span className="text-[10.5px] text-[color:var(--color-text-subtle)] tracking-wider uppercase mt-0.5">{health ? `v${health.version}` : 'v…'} · Soluções em TI</span>
          </div>
          <button type="button" className="ml-auto lg:hidden x-btn x-btn-ghost h-8 px-2" onClick={onClose} aria-label="Fechar menu"><X size={16} /></button>
        </div>

        <nav className="px-3 flex-1 overflow-y-auto" aria-label="Menu principal">
          <ul className="space-y-1">
            {items.map((it) => {
              const Icon = it.icon;
              const isActive = active === it.key;
              return (
                <li key={it.key}>
                  <button type="button" onClick={() => { onChange(it.key); onClose(); }} title={it.hint} aria-current={isActive ? 'page' : undefined}
                    className={cn('relative w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-[13.5px] transition-colors',
                      isActive ? 'nav-item-active bg-[color:var(--color-surface-3)] text-[color:var(--color-text)] font-semibold' : 'text-[color:var(--color-text-muted)] hover:bg-[color:var(--color-surface-2)] hover:text-[color:var(--color-text)]')}>
                    <span className="w-7 h-7 rounded-md flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${it.color} ${isActive ? 22 : 12}%, transparent)` }}>
                      <Icon size={15} style={{ color: it.color }} />
                    </span>
                    {it.label}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 pt-3 border-t border-[color:var(--color-line)]">
            <ul className="space-y-1">{footerItems.map((it) => { const Icon = it.icon; const isActive = active === it.key; return (
              <li key={it.key}><button type="button" onClick={() => { onChange(it.key); onClose(); }} title={it.hint} aria-current={isActive ? 'page' : undefined}
                className={cn('relative w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-[13.5px] transition-colors', isActive ? 'nav-item-active bg-[color:var(--color-surface-3)] text-[color:var(--color-text)] font-semibold' : 'text-[color:var(--color-text-muted)] hover:bg-[color:var(--color-surface-2)] hover:text-[color:var(--color-text)]')}>
                <span className="w-7 h-7 rounded-md flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${it.color} ${isActive ? 22 : 12}%, transparent)` }}><Icon size={15} style={{ color: it.color }} /></span>{it.label}</button></li>); })}</ul>
          </div>
        </nav>

        <div className="px-5 py-4 border-t border-[color:var(--color-line)] text-[11px] text-[color:var(--color-text-subtle)] space-y-2">
          <div className="flex items-center justify-between"><span>Armazenamento</span><span className="tabular-nums text-[color:var(--color-text-muted)]">{st ? `${bytes(used)} / ${bytes(st.logicalLimitBytes)}` : '—'}</span></div>
          <Meter label="Uso do armazenamento lógico" parts={st ? [{ value: used, color: 'var(--color-brand)' }, { value: Math.max(0, st.logicalLimitBytes - used), color: 'transparent' }] : []} />
          {auth?.state.user && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="truncate text-[color:var(--color-text-muted)]" title={auth.state.user.email}>{auth.state.user.name ?? auth.state.user.email}</span>
              <button type="button" onClick={() => void auth.logout()} className="flex items-center gap-1 hover:text-[color:var(--color-text)]" title="Encerrar sessão"><LogOut size={12} /> Sair</button>
            </div>
          )}
          {health?.build && (
            <div className="flex items-center justify-between gap-2" title={`Servidor: ${health.build.server.commit ?? 'commit desconhecido'}\nPainel: ${health.build.ui?.commit ?? 'sem build-info'} (${health.build.ui?.builtAt ?? '—'})`}>
              <span>Build</span>
              <span className="x-mono text-[color:var(--color-text-muted)]">{health.build.server.commit ? health.build.server.commit.slice(0, 7) : 'sem commit'}</span>
            </div>
          )}
          {health?.build?.uiMatches === false && <div className="text-[color:var(--color-warn)]">Painel desatualizado em relação ao servidor: rode npm run build:app e recarregue.</div>}
          <div className="flex items-center gap-1.5 pt-1">
            <ShieldCheck size={12} className="text-[color:var(--color-ok)]" />
            <span>{health ? (health.authMode === 'password' ? 'Conta local' : health.usingCloudflareAccess ? 'Cloudflare Access' : 'Acesso local (loopback)') : 'Conectando…'}{health ? ` · regras ${health.rulesVersion}` : ''}</span>
          </div>
        </div>
      </aside>
    </>
  );
}
