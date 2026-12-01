import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Download, AlertTriangle, ShieldAlert, Clock, RefreshCw, Upload, History, GitBranch, Copy, Info, ArrowRight,
  Layers, Hammer, Code, Palette, Puzzle, Workflow, Route, ListChecks, Wrench, Server, Database, CreditCard, Bot, Mail, Activity, FlaskConical, Box, Cpu, Cloud, Globe, CheckCircle2,
} from 'lucide-react';
import type { ProjectDetail, TechItem, Finding, EnvRef, PlanStep, ArchitectureReport, Capability, DiagnosticView } from '../../../api/contract.ts';
import { HeaderBar, Panel, Button, Chip, LoadingDots, Stat, EmptyState, ErrorBox, Tabs, Meter, Modal, SEVERITY_COLOR, SEVERITY_LABEL, SeverityBar } from '../components/ui';
import { api } from '../lib/api';
import { bytes, dateTime, duration, OVERALL_LABEL, OVERALL_HINT, PORT_LABEL, PORT_HINT, overallTone, ago } from '../lib/format';
import { ProjectActions, ArchivedBanner } from './ProjectActions';
import { ProjectEngineering } from './ProjectEngineering';
import { ProjectEvolution } from './ProjectEvolution';
import { ProjectAdaptation } from './ProjectAdaptation';
import { nav } from '../lib/nav';
import { StateChip } from './ImportPage';

type Tab = 'summary' | 'engineering' | 'findings' | 'env' | 'plan' | 'adaptation' | 'agents' | 'evolution' | 'versions';
type IconT = React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>;

const CAT: Record<TechItem['category'], { label: string; icon: IconT; color: string }> = {
  framework: { label: 'Framework', icon: Layers, color: 'var(--color-cat-2)' }, build: { label: 'Build', icon: Hammer, color: 'var(--color-cat-7)' },
  language: { label: 'Linguagem', icon: Code, color: 'var(--color-cat-6)' }, styling: { label: 'Estilo', icon: Palette, color: 'var(--color-cat-8)' },
  ui: { label: 'Interface', icon: Puzzle, color: 'var(--color-cat-5)' }, state: { label: 'Estado/dados', icon: Workflow, color: 'var(--color-cat-6)' },
  routing: { label: 'Rotas', icon: Route, color: 'var(--color-cat-2)' }, forms: { label: 'Formulários', icon: ListChecks, color: 'var(--color-cat-3)' },
  validation: { label: 'Validação', icon: CheckCircle2, color: 'var(--color-cat-3)' }, charts: { label: 'Gráficos', icon: Activity, color: 'var(--color-cat-4)' },
  utility: { label: 'Utilitário', icon: Wrench, color: 'var(--color-cat-7)' }, backend: { label: 'Backend', icon: Server, color: 'var(--color-cat-1)' },
  orm: { label: 'ORM', icon: Database, color: 'var(--color-cat-6)' }, database: { label: 'Banco de dados', icon: Database, color: 'var(--color-cat-2)' },
  payments: { label: 'Pagamentos', icon: CreditCard, color: 'var(--color-cat-4)' }, ai: { label: 'IA', icon: Bot, color: 'var(--color-cat-5)' },
  messaging: { label: 'Mensagens', icon: Mail, color: 'var(--color-cat-8)' }, monitoring: { label: 'Monitoramento', icon: Activity, color: 'var(--color-cat-3)' },
  testing: { label: 'Testes', icon: FlaskConical, color: 'var(--color-cat-3)' }, platform: { label: 'Plataforma de origem', icon: Box, color: 'var(--color-cat-1)' },
  runtime: { label: 'Runtime', icon: Cpu, color: 'var(--color-cat-4)' }, infra: { label: 'Infraestrutura', icon: Cloud, color: 'var(--color-cat-7)' },
};
const PORT_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'muted'> = { portable: 'ok', adapt: 'warn', replace: 'bad', remove: 'muted' };
const KIND: Record<string, string> = { rendering: 'Renderização', framework: 'Framework', runtime: 'Execução', service: 'Serviço', integration: 'Integração', structure: 'Estrutura' };
const RENDER: Record<string, string> = { spa: 'SPA (cliente)', ssr: 'SSR (servidor)', ssg: 'SSG (estática)', hybrid: 'Híbrida (servidor + cliente)', static: 'Site estático', api_only: 'Somente API', unknown: 'Não classificada' };
const CONF: Record<string, string> = { high: 'alta', medium: 'média', low: 'baixa' };
const BASIS: Record<string, string> = { observed: 'fato observado', inferred: 'inferência', needs_validation: 'requer validação' };
const CRED: Record<string, string> = { public_key: 'Pública', private_secret: 'Segredo', admin_token: 'Token admin', example: 'Exemplo', env_reference: 'Referência', unknown: 'A validar' };
const CRED_HINT: Record<string, string> = { public_key: 'Chave publicável por design (ex.: anon/publishable).', private_secret: 'Segredo que deve ficar só no servidor.', admin_token: 'Credencial com privilégio administrativo (ignora autorização).', example: 'Exemplo ou placeholder.', env_reference: 'Apenas referência a variável de ambiente.', unknown: 'Padrão genérico: confirme manualmente.' };
const ENVC: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'muted'; hint: string }> = { public_client: { label: 'Pública', tone: 'info', hint: 'Vai para o navegador por design.' }, secret_exposed: { label: 'Exposta', tone: 'bad', hint: 'Nome sugere segredo, mas o prefixo público a expõe no navegador.' }, server_secret: { label: 'Segredo', tone: 'warn', hint: 'Segredo do servidor; precisa existir no destino.' }, server_config: { label: 'Configuração', tone: 'muted', hint: 'Configuração do servidor.' } };
const LANG_COLOR = ['var(--color-cat-2)', 'var(--color-cat-4)', 'var(--color-cat-3)', 'var(--color-cat-5)', 'var(--color-cat-8)', 'var(--color-cat-6)', 'var(--color-cat-1)', 'var(--color-cat-7)'];

export function ProjectDetailPage({ slug, tab: tabParam, snapshot, onChanged }: { slug: string; tab?: string; snapshot?: number; onChanged: () => void }) {
  const [data, setData] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const tab = (['summary', 'engineering', 'findings', 'env', 'plan', 'adaptation', 'agents', 'evolution', 'versions'].includes(tabParam ?? '') ? tabParam : 'summary') as Tab;

  const load = useCallback(async () => {
    setError(null);
    const r = await api.get<ProjectDetail>(`/api/projects/${encodeURIComponent(slug)}${snapshot ? `?snapshot=${snapshot}` : ''}`);
    if (r.ok) setData(r.data); else setError(r.message);
  }, [slug, snapshot]);
  useEffect(() => { void load(); }, [load]);

  const reanalyze = async () => {
    setBusy('Reanalisando…'); setNotice(null);
    const r = await api.post<{ rulesVersion: string; durationMs: number }>(`/api/projects/${encodeURIComponent(slug)}/reanalyze`);
    setBusy(null);
    if (r.ok) { setNotice(`Reanálise concluída com as regras ${r.data.rulesVersion} em ${duration(r.data.durationMs)}.`); await load(); onChanged(); } else setError(r.message);
  };
  const makeCurrent = async (snapshotId: number) => {
    setConfirm(null); setBusy('Alterando versão vigente…');
    const r = await api.post(`/api/projects/${encodeURIComponent(slug)}/current`, { snapshotId });
    setBusy(null);
    if (r.ok) { setNotice('Versão vigente alterada. As demais versões continuam preservadas.'); nav.project(slug, tab); await load(); } else setError(r.message);
  };

  if (error && !data) return (
    <div><HeaderBar title="Projeto" subtitle={slug}><Button icon={ArrowLeft} onClick={() => nav.to('projects')}>Projetos</Button></HeaderBar><ErrorBox>{error}</ErrorBox></div>
  );
  if (!data) return <Panel><LoadingDots label="Carregando projeto" /></Panel>;

  const cur = data.current;
  const d = cur?.diagnostic ?? null;
  const viewingOld = cur && !cur.snapshot.current;
  const sev = { critical: 0, high: 0, medium: 0, low: 0, info: 0 } as Record<string, number>;
  for (const f of cur?.findings ?? []) sev[f.severity]++;
  const reportHref = (dl: boolean) => `/api/projects/${encodeURIComponent(slug)}/report.md?snapshot=${cur?.snapshot.id ?? ''}${dl ? '&download=1' : ''}`;

  return (
    <div>
      <HeaderBar title={data.project.name} subtitle={`${data.project.sourceType === 'github' ? 'GitHub' : 'ZIP'} · ${data.project.sourceRef ?? '—'} · criado ${dateTime(data.project.createdAt)}`}>
        <Button icon={ArrowLeft} variant="ghost" onClick={() => nav.to('projects')}>Projetos</Button>
        <Button icon={RefreshCw} onClick={() => void reanalyze()} loading={busy === 'Reanalisando…'} disabled={!!busy || !cur}>Reanalisar</Button>
        <Button icon={Upload} onClick={() => nav.to('import')}>Importar nova versão</Button>
        {cur && <a href={reportHref(true)}><Button icon={Download} variant="primary">Relatório (.md)</Button></a>}
        <ProjectActions project={data.project} onChanged={() => { void load(); onChanged(); }} />
      </HeaderBar>
      {data.project.archivedAt && <ArchivedBanner project={data.project} onChanged={() => { void load(); onChanged(); }} />}

      {notice && <div className="mb-4 x-panel p-3 text-[12.5px] flex items-center gap-2"><CheckCircle2 size={14} className="text-[color:var(--color-ok)]" />{notice}</div>}
      {error && <div className="mb-4"><ErrorBox>{error}</ErrorBox></div>}
      {viewingOld && (
        <div className="mb-4 x-panel p-3 text-[12.5px] flex flex-wrap items-center justify-between gap-2 border-[color-mix(in_oklab,var(--color-warn)_40%,var(--color-line))]">
          <span className="flex items-center gap-2"><History size={14} className="text-[color:var(--color-warn)]" />Você está vendo uma versão anterior (#{cur!.snapshot.id}, {dateTime(cur!.snapshot.createdAt)}). Ela não é a vigente.</span>
          <div className="flex gap-2"><Button onClick={() => nav.project(slug, tab)}>Ver vigente</Button><Button variant="primary" onClick={() => setConfirm(cur!.snapshot.id)}>Tornar vigente (rollback)</Button></div>
        </div>
      )}
      {d?.stale && (
        <div className="mb-4 x-panel p-3 text-[12.5px] flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2"><Info size={14} className="text-[color:var(--color-info)]" />Diagnóstico gerado com regras {d.rulesVersion}. Reanalise para obter a classificação arquitetural e o inventário de tecnologias da versão atual.</span>
          <Button icon={RefreshCw} onClick={() => void reanalyze()} disabled={!!busy}>Reanalisar agora</Button>
        </div>
      )}
      {data.related.length > 0 && (
        <div className="mb-4 x-panel p-3 text-[12.5px] flex flex-wrap items-center gap-2">
          <Copy size={14} className="text-[color:var(--color-warn)]" />
          <span>Possível duplicidade com:</span>
          {data.related.map((r) => <button key={r.projectId} type="button" className="x-chip hover:text-[color:var(--color-text)]" onClick={() => nav.project(r.slug)}>{r.name} ({r.reason === 'same_source' ? 'mesma origem' : r.reason === 'same_archive' ? 'mesmo arquivo' : 'mesmo conteúdo'})</button>)}
        </div>
      )}

      {!cur && <EmptyState icon={AlertTriangle} title="Projeto sem versão importada" description="A importação deste projeto não chegou a gerar um snapshot." />}

      {cur && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
            <Stat label="Diagnóstico" value={d ? <Chip tone={overallTone(d.overall)} title={OVERALL_HINT[d.overall]}>{OVERALL_LABEL[d.overall]}</Chip> : '—'} sub={d ? `regras ${d.rulesVersion}` : ''} />
            <Stat label="Arquitetura" value={<span className="text-[14px]">{d?.architecture ? RENDER[d.architecture.rendering] : '—'}</span>} sub={d?.architecture ? `confiança ${CONF[d.architecture.renderingConfidence]}` : 'reanalise para classificar'} />
            <Stat label="Arquivos" value={cur.snapshot.fileCount.toLocaleString('pt-BR')} sub={bytes(cur.snapshot.totalBytes)} />
            <Stat label="Achados" value={cur.findings.length} sub={<SeverityBar counts={sev} />} icon={ShieldAlert} color="var(--color-cat-1)" />
            <Stat label="Dependências" value={cur.dependencies.length} sub={`${d?.technologies?.length ?? 0} tecnologia(s) catalogada(s)`} />
            <Stat label="Versões" value={data.versions.length} sub={`vigente #${data.versions.find((v) => v.current)?.id ?? '—'}`} icon={GitBranch} color="var(--color-cat-5)" />
          </div>

          <Tabs<Tab> value={tab} onChange={(t) => nav.project(slug, t, snapshot)} tabs={[
            { id: 'summary', label: 'Resumo' }, { id: 'engineering', label: 'Engenharia', count: d?.technologies?.length },
            { id: 'findings', label: 'Achados', count: cur.findings.length }, { id: 'env', label: 'Variáveis', count: cur.env.length },
            { id: 'plan', label: 'Plano', count: cur.plan.length }, { id: 'adaptation', label: 'Adaptação e implantação' }, { id: 'agents', label: 'Engenharia IA' }, { id: 'evolution', label: 'Evolução' }, { id: 'versions', label: 'Versões e histórico', count: data.versions.length },
          ]} />

          {tab === 'summary' && <SummaryTab caps={d?.capabilities ?? []} limitations={d?.limitations ?? []} />}
          {tab === 'engineering' && <EngineeringTab detail={data} />}
          {tab === 'findings' && <FindingsTab findings={cur.findings} />}
          {tab === 'env' && <EnvTab env={cur.env} />}
          {tab === 'plan' && <PlanTab plan={cur.plan} notes={d?.planNotes ?? []} />}
          {tab === 'agents' && <ProjectEngineering slug={slug} />}
          {tab === 'adaptation' && <ProjectAdaptation slug={slug} />}
          {tab === 'evolution' && <ProjectEvolution slug={slug} />}
          {tab === 'versions' && <VersionsTab detail={data} slug={slug} onMakeCurrent={(id) => setConfirm(id)} />}
        </>
      )}

      {confirm !== null && (
        <Modal title="Alterar a versão vigente?" onClose={() => setConfirm(null)} actions={<><Button onClick={() => setConfirm(null)}>Cancelar</Button><Button variant="primary" onClick={() => void makeCurrent(confirm)}>Confirmar</Button></>}>
          A versão #{confirm} passará a ser usada em diagnósticos, planos e relatórios. Nenhuma versão é apagada e a operação pode ser revertida a qualquer momento. A alteração fica registrada na auditoria.
        </Modal>
      )}
    </div>
  );
}

export function SummaryTab({ caps, limitations }: { caps: Capability[]; limitations: string[] }) {
  return (
    <div className="space-y-6">
      <Panel padding="none">
        <div className="p-4 border-b border-[color:var(--color-line)]"><h2 className="text-[14px] font-semibold">Diagnóstico por capacidade <span className="text-[11.5px] font-normal text-[color:var(--color-text-muted)]">· relativo à Modalidade A (PostgreSQL nativo)</span></h2></div>
        <div className="x-table-wrap">
          <table className="x-table">
            <thead><tr><th>Capacidade</th><th>Estado</th><th>Esforço</th><th>Resumo</th><th>Alternativas (A+ / B)</th></tr></thead>
            <tbody>
              {caps.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium min-w-[160px]">{c.label}</td>
                  <td><Chip tone={c.state === 'not_used' ? 'muted' : overallTone(c.state)} title={OVERALL_HINT[c.state]}>{OVERALL_LABEL[c.state]}</Chip></td>
                  <td><Chip tone={c.effort === 'L' ? 'bad' : c.effort === 'M' ? 'warn' : c.effort === 'S' ? 'info' : 'muted'}>{c.effort === 'none' ? '—' : c.effort}</Chip></td>
                  <td className="text-[12.5px] text-[color:var(--color-text-muted)] leading-snug min-w-[260px]">{c.summary}</td>
                  <td className="text-[11.5px] text-[color:var(--color-text-subtle)] min-w-[180px]">{c.state === 'not_used' ? '—' : <>A+: {c.alternatives.aplus}<br />B: {c.alternatives.selfhosted}</>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {limitations.length > 0 && (
        <Panel>
          <h2 className="text-[14px] font-semibold mb-3 flex items-center gap-2"><AlertTriangle size={14} className="text-[color:var(--color-warn)]" /> Limitações desta análise</h2>
          <ul className="text-[12.5px] text-[color:var(--color-text-muted)] space-y-1.5">{limitations.map((l) => <li key={l}>— {l}</li>)}</ul>
        </Panel>
      )}
    </div>
  );
}

export function EngineeringTab({ detail }: { detail: ProjectDetail }) {
  const d = detail.current!.diagnostic;
  if (!d?.architecture || !d.technologies) return <EmptyState icon={Layers} title="Inventário indisponível para esta análise" description="Esta versão foi analisada com regras anteriores. Use “Reanalisar” para gerar a classificação arquitetural, o mapa de componentes e o inventário de tecnologias." />;
  const a = d.architecture;
  const langs = Object.entries(d.stats.languageBytes ?? {}).filter(([k]) => !['json', 'markdown'].includes(k)).sort((x, y) => y[1] - x[1]);
  const totalLang = langs.reduce((n, [, v]) => n + v, 0);
  const byCat = new Map<string, TechItem[]>();
  for (const t of d.technologies) byCat.set(t.category, [...(byCat.get(t.category) ?? []), t]);

  return (
    <div className="space-y-6">
      <div className="grid xl:grid-cols-3 gap-6">
        <Panel className="xl:col-span-2">
          <h2 className="text-[14px] font-semibold mb-1">Classificação arquitetural</h2>
          <p className="text-[12.5px] text-[color:var(--color-text-muted)] mb-3">{a.summary}</p>
          <div className="flex flex-wrap gap-2 mb-4">
            <Chip tone="brand">{RENDER[a.rendering]}</Chip><Chip>confiança {CONF[a.renderingConfidence]}</Chip><Chip tone={a.renderingBasis === 'observed' ? 'ok' : 'warn'}>{BASIS[a.renderingBasis]}</Chip>
            {a.monorepo.detected && <Chip tone="info">monorepositório</Chip>}
          </div>
          <ArchMap a={a} techs={d.technologies} supabase={d.supabase} />
        </Panel>
        <Panel>
          <h2 className="text-[14px] font-semibold mb-3">Distribuição por linguagem <span className="text-[11.5px] font-normal text-[color:var(--color-text-muted)]">(bytes)</span></h2>
          {langs.length === 0 ? <p className="text-[12px] text-[color:var(--color-text-muted)]">Sem código-fonte reconhecido.</p> : (
            <>
              <Meter label="Distribuição por linguagem" parts={langs.map(([k, v], i) => ({ value: v, color: LANG_COLOR[i % LANG_COLOR.length], title: k }))} />
              <ul className="mt-3 space-y-1.5 text-[12.5px]">
                {langs.slice(0, 8).map(([k, v], i) => (
                  <li key={k} className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: LANG_COLOR[i % LANG_COLOR.length] }} /><span className="flex-1">{k}</span><span className="tabular-nums text-[color:var(--color-text-muted)]">{((v / totalLang) * 100).toFixed(1)}%</span><span className="tabular-nums text-[11px] text-[color:var(--color-text-subtle)] w-[70px] text-right">{bytes(v)}</span></li>
                ))}
              </ul>
            </>
          )}
        </Panel>
      </div>

      <Panel padding="none">
        <div className="p-4 border-b border-[color:var(--color-line)]"><h2 className="text-[14px] font-semibold">Componentes e integrações detectados</h2><p className="text-[11.5px] text-[color:var(--color-text-muted)] mt-0.5">Cada item mostra a evidência, a confiança e se é fato observado ou inferência.</p></div>
        <div className="x-table-wrap">
          <table className="x-table">
            <thead><tr><th>Componente</th><th>Tipo</th><th>Confiança</th><th>Base</th><th>Evidências</th></tr></thead>
            <tbody>
              {a.detections.map((x) => (
                <tr key={x.id}>
                  <td className="font-medium min-w-[180px]">{x.label}{x.note && <div className="text-[11px] font-normal text-[color:var(--color-text-subtle)] mt-0.5">{x.note}</div>}</td>
                  <td className="text-[12px] whitespace-nowrap">{KIND[x.kind] ?? x.kind}</td>
                  <td><Chip tone={x.confidence === 'high' ? 'ok' : x.confidence === 'medium' ? 'warn' : 'muted'}>{CONF[x.confidence]}</Chip></td>
                  <td className="text-[12px]">{BASIS[x.basis]}</td>
                  <td className="text-[11.5px] text-[color:var(--color-text-muted)] min-w-[260px]">{x.evidence.slice(0, 4).map((e, i) => <div key={i} className="x-break">{e.file && <span className="x-mono">{e.file}{e.line ? `:${e.line}` : ''} </span>}{e.detail}</div>)}</td>
                </tr>
              ))}
              {a.detections.length === 0 && <tr><td colSpan={5} className="text-[12px] text-[color:var(--color-text-muted)]">Nenhum componente adicional detectado.</td></tr>}
            </tbody>
          </table>
        </div>
        {a.externalHosts.length > 0 && <div className="p-4 border-t border-[color:var(--color-line)] text-[12px]"><span className="text-[color:var(--color-text-muted)] flex items-center gap-1.5 mb-1.5"><Globe size={12} /> Hosts externos citados no código</span><div className="flex flex-wrap gap-1.5">{a.externalHosts.map((h) => <Chip key={h.host}>{h.host} · {h.files}</Chip>)}</div></div>}
      </Panel>

      <div>
        <h2 className="text-[14px] font-semibold mb-3">Inventário de tecnologias</h2>
        {[...byCat.entries()].map(([cat, list]) => (
          <div key={cat} className="mb-5">
            <div className="text-[11px] uppercase tracking-wider font-semibold text-[color:var(--color-text-subtle)] mb-2">{CAT[cat as TechItem['category']]?.label ?? cat}</div>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 250px), 1fr))' }}>{list.map((t) => <TechCard key={t.id} t={t} />)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TechCard({ t }: { t: TechItem }) {
  const c = CAT[t.category] ?? { label: t.category, icon: Box, color: 'var(--color-cat-7)' };
  const Icon = c.icon;
  return (
    <div className="x-panel p-4 flex flex-col gap-2 min-w-0">
      <div className="flex items-start gap-3">
        <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${c.color} 16%, transparent)`, border: `1px solid color-mix(in oklab, ${c.color} 35%, transparent)` }}><Icon size={17} style={{ color: c.color }} /></span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-[13.5px] x-break">{t.name}</div>
          {t.versions && t.versions.length > 1
            ? <ul className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)] leading-snug">{t.versions.map((v) => <li key={v.package} className="truncate" title={`${v.package} ${v.version}`}>{v.package} {v.version}</li>)}</ul>
            : <div className="x-mono text-[11px] text-[color:var(--color-text-subtle)]">{t.version ?? t.versions?.[0]?.version ?? 'sem versão declarada'}</div>}
        </div>
        <Chip tone={PORT_TONE[t.portability]} title={PORT_HINT[t.portability]}>{PORT_LABEL[t.portability]}</Chip>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-[color:var(--color-text-muted)]">
        <span>{t.components} {t.packages.length ? 'pacote(s)' : 'componente(s)'}</span>
        <span>{t.usedInFiles} arquivo(s)</span>
        <span>esforço {t.effort === 'none' ? '—' : t.effort}</span>
        {t.basis !== 'observed' && <span>· {BASIS[t.basis]}</span>}
      </div>
      {(t.risk || t.note) && <p className="text-[11.5px] leading-snug" style={{ color: t.risk ? 'var(--color-warn)' : 'var(--color-text-subtle)' }}>{t.risk ?? t.note}</p>}
      <details className="text-[11px] text-[color:var(--color-text-subtle)]"><summary className="cursor-pointer">evidências</summary><ul className="mt-1 x-mono x-break">{t.evidence.map((e) => <li key={e}>{e}</li>)}{t.packages.length > 1 && <li>{t.packages.join(', ')}</li>}</ul></details>
    </div>
  );
}

/** Mapa simplificado: só desenha camadas sustentadas por evidência. */
function ArchMap({ a, techs, supabase }: { a: ArchitectureReport; techs: TechItem[]; supabase: DiagnosticView['supabase'] | undefined }) {
  const ids = new Set(a.detections.map((x) => x.id));
  const front = a.rendering !== 'api_only' && a.rendering !== 'unknown' ? [RENDER[a.rendering]] : a.rendering === 'unknown' && techs.some((t) => t.category === 'framework') ? ['Frontend (não classificado)'] : [];
  const server: string[] = [];
  if (ids.has('api-server')) server.push(a.detections.find((x) => x.id === 'api-server')!.label);
  if (supabase?.detected) server.push('API Supabase (PostgREST/Auth)');
  if (ids.has('supabase-edge')) server.push(a.detections.find((x) => x.id === 'supabase-edge')!.label);
  if (ids.has('cf-workers')) server.push('Cloudflare Workers');
  if (ids.has('nitro')) server.push('Servidor Nitro');
  if (ids.has('jobs')) server.push('Jobs/filas');
  const data: string[] = [];
  if (supabase?.sql?.tables?.length) data.push(`PostgreSQL · ${supabase.sql.tables.length} tabela(s) · ${supabase.sql.policies.length} RLS`);
  else if (techs.some((t) => t.category === 'database' || t.category === 'orm')) data.push('Banco de dados');
  if (supabase?.storage?.used) data.push('Storage de arquivos');
  if (supabase?.auth?.used) data.push('Usuários (Auth)');
  const ext = a.detections.filter((x) => x.kind === 'integration').map((x) => x.label);
  const cols = [{ t: 'Cliente', items: front, c: 'var(--color-cat-2)' }, { t: 'Servidor / funções', items: server, c: 'var(--color-cat-1)' }, { t: 'Dados', items: data, c: 'var(--color-cat-3)' }, { t: 'Externos', items: ext, c: 'var(--color-cat-4)' }].filter((x) => x.items.length);
  if (!cols.length) return <p className="text-[12px] text-[color:var(--color-text-muted)]">Evidências insuficientes para desenhar o mapa.</p>;
  return (
    <div className="flex flex-col md:flex-row md:items-stretch gap-2" aria-label="Mapa de arquitetura">
      {cols.map((col, i) => (
        <div key={col.t} className="flex md:flex-col items-center md:items-stretch gap-2 flex-1 min-w-0">
          <div className="flex-1 w-full rounded-lg p-3" style={{ border: `1px solid color-mix(in oklab, ${col.c} 40%, var(--color-line))`, background: `color-mix(in oklab, ${col.c} 7%, var(--color-surface))` }}>
            <div className="text-[10.5px] uppercase tracking-wider font-semibold mb-2" style={{ color: col.c }}>{col.t}</div>
            <ul className="space-y-1 text-[12px]">{col.items.map((x) => <li key={x} className="x-break">{x}</li>)}</ul>
          </div>
          {i < cols.length - 1 && <ArrowRight size={14} className="hidden md:block self-center shrink-0 text-[color:var(--color-text-subtle)]" />}
        </div>
      ))}
    </div>
  );
}

export function FindingsTab({ findings }: { findings: Finding[] }) {
  const [cat, setCat] = useState('all');
  const cats = useMemo(() => [...new Set(findings.map((f) => f.category))], [findings]);
  const list = findings.filter((f) => cat === 'all' || f.category === cat);
  if (!findings.length) return <EmptyState icon={ShieldAlert} title="Nenhum achado" description="As heurísticas não encontraram problemas. Isso não comprova que o projeto esteja seguro — veja as limitações no Resumo." />;
  return (
    <Panel padding="none">
      <div className="p-3 border-b border-[color:var(--color-line)] flex flex-wrap gap-1.5">
        {['all', ...cats].map((c) => <button key={c} type="button" onClick={() => setCat(c)} className={`x-chip ${cat === c ? 'x-chip-brand' : ''}`}>{c === 'all' ? 'todos' : c}</button>)}
      </div>
      <ul className="divide-y divide-[color:var(--color-line-soft)]">
        {list.map((f, i) => (
          <li key={`${f.code}-${f.file ?? ''}-${f.line ?? ''}-${i}`} className="px-4 py-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="x-chip" style={{ color: SEVERITY_COLOR[f.severity], borderColor: `color-mix(in oklab, ${SEVERITY_COLOR[f.severity]} 40%, var(--color-line))` }}>{SEVERITY_LABEL[f.severity]}</span>
              <span className="text-[13px] font-medium">{f.title}</span>
              {f.credentialClass && <Chip tone={f.credentialClass === 'public_key' || f.credentialClass === 'example' ? 'muted' : 'warn'} title={CRED_HINT[f.credentialClass]}>{CRED[f.credentialClass]}</Chip>}
              <span className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)]">{f.code}</span>
            </div>
            <div className="text-[12px] text-[color:var(--color-text-muted)] leading-snug mt-1 space-y-0.5">
              {f.detail && <p>{f.detail}</p>}
              {f.file && <p className="x-mono text-[11px] x-break">{f.file}{f.line ? `:${f.line}` : ''}</p>}
              {f.recommendation && <p className="text-[color:var(--color-accent)]">↳ {f.recommendation}</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="p-3 text-[11px] text-[color:var(--color-text-subtle)] border-t border-[color:var(--color-line)]">Valores de credenciais nunca são armazenados nem exibidos: somente tipo, arquivo e linha.</p>
    </Panel>
  );
}

export function EnvTab({ env }: { env: EnvRef[] }) {
  if (!env.length) return <EmptyState icon={Layers} title="Nenhuma variável de ambiente referenciada" description="Nem no código nem em arquivos .env/.env.example." />;
  return (
    <Panel padding="none">
      <div className="p-4 border-b border-[color:var(--color-line)] text-[12px] text-[color:var(--color-text-muted)]">Somente nomes. Os valores não são importados; o ambiente de destino precisará fornecê-los.</div>
      <div className="x-table-wrap">
        <table className="x-table">
          <thead><tr><th>Nome</th><th>Classificação</th><th>Origem</th><th>Em .env</th><th>Locais</th></tr></thead>
          <tbody>
            {env.map((e) => (
              <tr key={e.name}>
                <td className="x-mono text-[12px] x-break">{e.name}{e.supabaseRelated && <span className="ml-2"><Chip tone="brand">supabase</Chip></span>}</td>
                <td><Chip tone={ENVC[e.classification]?.tone ?? 'muted'} title={ENVC[e.classification]?.hint}>{ENVC[e.classification]?.label ?? '—'}</Chip>{e.exampleOnly && <div className="text-[10.5px] text-[color:var(--color-text-subtle)] mt-1">só em arquivo de exemplo</div>}</td>
                <td className="text-[12px]">{e.sources.join(', ')}</td>
                <td>{e.definedInDotenv ? <Chip tone="info">sim{e.dotenvHasValue ? ' (com valor)' : ''}</Chip> : <Chip>não</Chip>}</td>
                <td className="x-mono text-[11px] text-[color:var(--color-text-muted)] max-w-[320px]">{e.locations.slice(0, 3).map((l, i) => <div key={i} className="truncate" title={l.file}>{l.file}{l.line ? `:${l.line}` : ''}</div>)}{e.locations.length > 3 && <div>+{e.locations.length - 3}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function PlanTab({ plan, notes = [] }: { plan: PlanStep[]; notes?: string[] }) {
  const groups = useMemo(() => {
    const m = new Map<number, { title: string; steps: PlanStep[] }>();
    for (const s of plan) { const g = m.get(s.phase) ?? { title: s.phaseTitle, steps: [] }; g.steps.push(s); m.set(s.phase, g); }
    return [...m.entries()].sort(([x], [y]) => x - y);
  }, [plan]);
  if (!plan.length) return <EmptyState icon={Route} title="Sem plano" description="Nenhum passo foi gerado para esta versão." />;
  return (
    <Panel>
      <p className="text-[12px] text-[color:var(--color-text-muted)] mb-4">Documento de planejamento: nada é executado automaticamente. Passos marcados exigem aprovação humana.</p>
      <div className="space-y-5">
        {groups.map(([phase, g]) => (
          <div key={phase}>
            <div className="text-[11px] uppercase text-[color:var(--color-text-subtle)] font-semibold tracking-wider">Fase {phase}</div>
            <h3 className="text-[13.5px] font-semibold mb-2">{g.title}</h3>
            <ul className="space-y-1.5 pl-3 border-l border-[color:var(--color-line)]">
              {g.steps.map((s) => (
                <li key={s.id} className="text-[13px] py-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)]">{s.id}</span>
                    <span className="font-medium">{s.title}</span>
                    <Chip tone={s.effort === 'L' ? 'bad' : s.effort === 'M' ? 'warn' : 'info'}>{s.effort === 'none' ? '—' : s.effort}</Chip>
                    {s.requiresApproval && <Chip tone="brand"><Clock size={10} /> aprovação humana</Chip>}
                  </div>
                  <p className="text-[12px] text-[color:var(--color-text-muted)] leading-snug mt-0.5">{s.description}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {notes.length > 0 && (
        <div className="mt-5 pt-4 border-t border-[color:var(--color-line)]">
          <div className="text-[11px] uppercase text-[color:var(--color-text-subtle)] font-semibold tracking-wider mb-1.5">Fases não incluídas</div>
          <ul className="text-[12px] text-[color:var(--color-text-muted)] space-y-1">{notes.map((n) => <li key={n}>— {n}</li>)}</ul>
        </div>
      )}
    </Panel>
  );
}

export function VersionsTab({ detail, slug, onMakeCurrent }: { detail: ProjectDetail; slug: string; onMakeCurrent: (id: number) => void }) {
  const viewing = detail.current?.snapshot.id;
  const imp = detail.deletionImpact;
  return (
    <div className="space-y-6">
      <Panel padding="none">
        <div className="p-4 border-b border-[color:var(--color-line)]"><h2 className="text-[14px] font-semibold flex items-center gap-2"><GitBranch size={14} className="text-[color:var(--color-cat-5)]" /> Versões (snapshots imutáveis)</h2></div>
        <div className="x-table-wrap">
          <table className="x-table">
            <thead><tr><th>Versão</th><th>Conteúdo (hash)</th><th>Arquivos</th><th>Tamanho</th><th>Importada</th><th>Compartilhada</th><th></th></tr></thead>
            <tbody>
              {detail.versions.map((v) => (
                <tr key={v.id}>
                  <td className="whitespace-nowrap">#{v.id} {v.current && <Chip tone="ok">vigente</Chip>} {v.id === viewing && !v.current && <Chip tone="warn">visualizando</Chip>}</td>
                  <td className="x-mono text-[11.5px]" title={v.contentHash}>{v.contentHash.slice(0, 12)}…</td>
                  <td className="tabular-nums">{v.fileCount}</td>
                  <td className="tabular-nums whitespace-nowrap">{bytes(v.totalBytes)}</td>
                  <td className="text-[12px] whitespace-nowrap" title={dateTime(v.createdAt)}>{ago(v.createdAt)}</td>
                  <td className="text-[12px]">{v.sharedWith ? `com ${v.sharedWith} projeto(s)` : '—'}</td>
                  <td className="whitespace-nowrap"><div className="flex gap-2 justify-end">
                    {v.id !== viewing && <Button variant="ghost" onClick={() => nav.project(slug, 'versions', v.current ? undefined : v.id)}>ver</Button>}
                    {!v.current && <Button onClick={() => onMakeCurrent(v.id)}>tornar vigente</Button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel padding="none">
        <div className="p-4 border-b border-[color:var(--color-line)]"><h2 className="text-[14px] font-semibold flex items-center gap-2"><History size={14} className="text-[color:var(--color-cat-5)]" /> Importações deste projeto</h2></div>
        <div className="x-table-wrap">
          <table className="x-table">
            <thead><tr><th>#</th><th>Modo</th><th>Estado</th><th>Resultado</th><th>Commit</th><th>Início</th><th>Duração</th></tr></thead>
            <tbody>
              {detail.imports.map((i) => (
                <tr key={i.id}>
                  <td className="x-mono text-[11.5px]">{i.id}</td>
                  <td className="text-[12px]">{i.mode === 'version' ? 'nova versão' : 'novo projeto'}</td>
                  <td><StateChip state={i.state} /></td>
                  <td className="text-[12px] text-[color:var(--color-text-muted)]">{i.outcome ?? i.failureCode ?? '—'}</td>
                  <td className="x-mono text-[11px]">{i.commitSha ? i.commitSha.slice(0, 10) : '—'}</td>
                  <td className="x-mono text-[11.5px] whitespace-nowrap">{dateTime(i.startedAt)}</td>
                  <td className="x-mono text-[11.5px]">{duration(i.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel>
        <h2 className="text-[14px] font-semibold mb-2">Impacto de uma exclusão</h2>
        <p className="text-[12.5px] text-[color:var(--color-text-muted)] leading-relaxed">
          Use “Excluir” no topo para mover à lixeira (recuperável); a exclusão definitiva é feita na lixeira por um administrador. Impacto calculado agora: {imp.snapshots} versão(ões);
          {' '}{imp.exclusiveHashes.length} snapshot(s) exclusivo(s) deste projeto ({bytes(imp.reclaimableBytes)} recuperáveis);
          {' '}{imp.sharedHashes.length} snapshot(s) compartilhado(s) com outros projetos, que seriam preservados.
        </p>
      </Panel>
    </div>
  );
}
