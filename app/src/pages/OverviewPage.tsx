import { useEffect, useState } from 'react';
import { FolderGit2, HardDrive, ShieldAlert, Activity, Upload, RefreshCw, Stethoscope, History } from 'lucide-react';
import type { OverviewData } from '../../../api/contract.ts';
import { HeaderBar, Panel, Chip, Stat, LoadingDots, EmptyState, Button, ErrorBox, Meter, SEVERITY_COLOR, SEVERITY_LABEL } from '../components/ui';
import { api } from '../lib/api';
import { bytes, ago, OVERALL_LABEL } from '../lib/format';
import { nav } from '../lib/nav';

const ACTION: Record<string, string> = {
  'import.started': 'Importação iniciada', 'import.completed': 'Importação concluída', 'import.rejected': 'Importação rejeitada', 'import.failed': 'Importação falhou',
  'import.interrupted': 'Importações interrompidas por reinício', 'project.reanalyzed': 'Projeto reanalisado', 'project.version.select': 'Versão vigente alterada', 'project.reanalyze.failed': 'Reanálise falhou',
};
const OVERALL_COLOR: Record<string, string> = { compatible: 'var(--color-ok)', adaptation: 'var(--color-warn)', blocking: 'var(--color-bad)', unknown: 'var(--color-info)', not_used: 'var(--color-text-subtle)' };

export function OverviewPage() {
  const [o, setO] = useState<OverviewData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = async () => { const r = await api.get<OverviewData>('/api/overview'); if (r.ok) { setO(r.data); setErr(null); } else setErr(r.message); };
  useEffect(() => { void load(); }, []);

  if (err && !o) return <div><HeaderBar title="Visão geral" /><ErrorBox>{err}</ErrorBox></div>;
  if (!o) return <Panel><LoadingDots label="Carregando indicadores" /></Panel>;
  const st = o.storage;
  const sevTotal = Object.values(o.findings).reduce((n, v) => n + v, 0);

  return (
    <div>
      <HeaderBar title="Visão geral" subtitle="Seu código. Seu servidor. Sua autonomia. — indicadores calculados a partir do banco do XImport.">
        <Button variant="ghost" icon={RefreshCw} onClick={() => void load()}>Atualizar</Button>
        <Button variant="primary" icon={Upload} onClick={() => nav.to('import')}>Nova importação</Button>
      </HeaderBar>

      {o.projects.total === 0 ? (
        <EmptyState icon={FolderGit2} title="Comece importando um projeto" description="Traga um repositório público do GitHub ou um ZIP. O XImport identifica a engenharia do sistema, os riscos e o caminho até a sua própria infraestrutura — sem executar o código importado.">
          <Button variant="primary" icon={Upload} onClick={() => nav.to('import')}>Importar agora</Button>
        </EmptyState>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Stat label="Projetos" value={o.projects.total} sub={`${o.projects.github} GitHub · ${o.projects.zip} ZIP`} icon={FolderGit2} color="var(--color-cat-2)" />
          <Stat label="Importações" value={o.imports.total} sub={`${o.imports.completed} concluídas · ${o.imports.failed + o.imports.rejected} com falha${o.imports.running ? ` · ${o.imports.running} em andamento` : ''}`} icon={History} color="var(--color-cat-5)" />
          <Stat label="Achados (versões vigentes)" value={sevTotal} sub={`${o.findings.critical} crítico(s) · ${o.findings.high} alto(s)`} icon={ShieldAlert} color="var(--color-cat-1)" />
          <Stat label="Armazenamento livre" value={bytes(st.effectiveRemainingBytes)} sub={`limitado pelo ${st.limitedBy === 'logical' ? 'limite lógico' : 'disco físico'}`} icon={HardDrive} color="var(--color-cat-6)" tone="brand" />
        </div>
      )}

      <div className="grid xl:grid-cols-3 gap-6">
        <Panel>
          <h3 className="text-[13.5px] font-semibold mb-3 flex items-center gap-2"><HardDrive size={14} className="text-[color:var(--color-cat-6)]" /> Armazenamento</h3>
          <div className="space-y-4 text-[12.5px]">
            <div>
              <div className="flex justify-between mb-1"><span className="text-[color:var(--color-text-muted)]">Lógico (snapshots)</span><span className="tabular-nums">{bytes(st.usedBytes)} de {bytes(st.logicalLimitBytes)}</span></div>
              <Meter label="Uso lógico" parts={[{ value: st.usedBytes, color: 'var(--color-brand)' }, { value: Math.max(0, st.logicalLimitBytes - st.usedBytes), color: 'transparent' }]} />
            </div>
            <div>
              <div className="flex justify-between mb-1"><span className="text-[color:var(--color-text-muted)]">Disco físico do volume</span><span className="tabular-nums">{bytes(st.physicalTotalBytes - st.physicalFreeBytes)} de {bytes(st.physicalTotalBytes)}</span></div>
              <Meter label="Uso físico" parts={[{ value: st.physicalTotalBytes - st.physicalFreeBytes, color: 'var(--color-cat-6)' }, { value: st.reserveBytes, color: 'var(--color-warn)', title: 'reserva' }, { value: Math.max(0, st.physicalFreeBytes - st.reserveBytes), color: 'transparent' }]} />
              <p className="text-[11px] text-[color:var(--color-text-subtle)] mt-1">Inclui outros dados do volume. Reserva mínima de {bytes(st.reserveBytes)} (âmbar).</p>
            </div>
          </div>
        </Panel>

        <Panel>
          <h3 className="text-[13.5px] font-semibold mb-3 flex items-center gap-2"><Stethoscope size={14} className="text-[color:var(--color-cat-3)]" /> Diagnósticos e achados</h3>
          {o.projects.total === 0 ? <p className="text-[12px] text-[color:var(--color-text-muted)]">Sem projetos.</p> : (
            <div className="space-y-4 text-[12.5px]">
              <div>
                <div className="text-[color:var(--color-text-muted)] mb-1">Estado geral dos projetos</div>
                <Meter label="Estado geral" parts={Object.entries(o.overall).map(([k, v]) => ({ value: v ?? 0, color: OVERALL_COLOR[k], title: `${OVERALL_LABEL[k]}: ${v}` }))} />
                <div className="flex flex-wrap gap-2 mt-2">{Object.entries(o.overall).map(([k, v]) => <span key={k} className="flex items-center gap-1 text-[11.5px]"><span className="w-2 h-2 rounded-sm" style={{ background: OVERALL_COLOR[k] }} />{OVERALL_LABEL[k]} {v}</span>)}</div>
              </div>
              <div>
                <div className="text-[color:var(--color-text-muted)] mb-1">Achados por severidade</div>
                <Meter label="Severidade" parts={(['critical', 'high', 'medium', 'low', 'info'] as const).map((k) => ({ value: o.findings[k], color: SEVERITY_COLOR[k] }))} />
                <div className="flex flex-wrap gap-2 mt-2">{(['critical', 'high', 'medium', 'low', 'info'] as const).map((k) => <span key={k} className="flex items-center gap-1 text-[11.5px]"><span className="w-2 h-2 rounded-sm" style={{ background: SEVERITY_COLOR[k] }} />{SEVERITY_LABEL[k]} {o.findings[k]}</span>)}</div>
              </div>
              {o.projects.stale > 0 && <p className="text-[11.5px] text-[color:var(--color-info)]">{o.projects.stale} projeto(s) analisado(s) com regras anteriores à {o.rulesVersion} — abra o projeto e use “Reanalisar”.</p>}
            </div>
          )}
        </Panel>

        <Panel>
          <h3 className="text-[13.5px] font-semibold mb-3 flex items-center gap-2"><Activity size={14} className="text-[color:var(--color-cat-4)]" /> Atividade recente</h3>
          {o.recent.length === 0 ? <p className="text-[12px] text-[color:var(--color-text-muted)]">Nenhum evento registrado.</p> : (
            <ul className="space-y-2 text-[12.5px]">
              {o.recent.slice(0, 8).map((e) => (
                <li key={e.id} className="flex items-start gap-2">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: e.outcome === 'ok' ? 'var(--color-ok)' : 'var(--color-bad)' }} />
                  <span className="flex-1 min-w-0">{ACTION[e.action] ?? e.action}{e.targetId ? <span className="text-[color:var(--color-text-subtle)]"> · {e.targetType} {e.targetId}</span> : null}</span>
                  <span className="text-[11px] text-[color:var(--color-text-subtle)] whitespace-nowrap">{ago(e.ts)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-[color:var(--color-text-subtle)] mt-3">Trilha de auditoria append-only com hash encadeado. <Chip>v{o.version}</Chip></p>
        </Panel>
      </div>
    </div>
  );
}
