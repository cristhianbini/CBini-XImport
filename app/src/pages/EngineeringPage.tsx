import { useCallback, useEffect, useState } from 'react';
import { Bot, Cpu, PlugZap, RefreshCw, ShieldAlert, Workflow, CheckCircle2, Info } from 'lucide-react';
import type { EngineOverview, AgentRole } from '../../../api/contract.ts';
import { HeaderBar, Panel, Chip, Stat, LoadingDots, ErrorBox, Tabs, Button, Field, TextInput, EmptyState } from '../components/ui';
import { api } from '../lib/api';
import { dateTime, ago } from '../lib/format';
import { MISSION_STATE, MODE, TOOL } from '../lib/labels';
import { nav } from '../lib/nav';

type Tab = 'missions' | 'agents' | 'providers';

export function EngineeringPage() {
  const [o, setO] = useState<EngineOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('missions');
  const load = useCallback(async () => { const r = await api.get<EngineOverview>('/api/engine/overview'); if (r.ok) { setO(r.data); setErr(null); } else setErr(r.message); }, []);
  useEffect(() => { void load(); }, [load]);
  if (err && !o) return <div><HeaderBar title="Central de Engenharia" /><ErrorBox>{err}</ErrorBox></div>;
  if (!o) return <Panel><LoadingDots label="Carregando a Central de Engenharia" /></Panel>;
  const active = o.missions.filter((m) => m.state === 'active' || m.state === 'planned').length;

  return (
    <div>
      <HeaderBar title="Central de Engenharia" subtitle="Equipe de agentes, missões, aprovações e memória de engenharia. O diagnóstico inicial continua 100% determinístico.">
        <Button variant="ghost" icon={RefreshCw} onClick={() => void load()}>Atualizar</Button>
      </HeaderBar>
      <div className="mb-5 x-panel p-3 text-[12.5px] flex items-start gap-2 border-[color-mix(in_oklab,var(--color-info)_40%,var(--color-line))]">
        <Info size={14} className="mt-0.5 shrink-0 text-[color:var(--color-info)]" />
        <span><strong>Execução por IA: indisponível nesta versão.</strong> {o.engine.reason}</span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Stat label="Missões abertas" value={active} sub={`${o.missions.length} no total`} icon={Workflow} color="var(--color-cat-5)" />
        <Stat label="Aprovações pendentes" value={o.pendingApprovals} icon={ShieldAlert} color="var(--color-cat-1)" />
        <Stat label="Provedores" value={o.providers.length} sub={`${o.models.length} modelo(s) no catálogo`} icon={PlugZap} color="var(--color-cat-6)" />
        <Stat label="Consumo registrado" value={`${(o.usage.tokensIn + o.usage.tokensOut).toLocaleString('pt-BR')} tokens`} sub={`US$ ${o.usage.costUsd.toFixed(2)} · nenhuma execução real ainda`} icon={Cpu} color="var(--color-cat-4)" />
      </div>
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'missions', label: 'Missões', count: o.missions.length }, { id: 'agents', label: 'Agentes e modelos', count: o.roles.length }, { id: 'providers', label: 'Provedores', count: o.providers.length }]} />
      {tab === 'missions' && <MissionsList o={o} />}
      {tab === 'agents' && <AgentsTab o={o} onChanged={load} />}
      {tab === 'providers' && <ProvidersTab o={o} onChanged={load} />}
    </div>
  );
}

function MissionsList({ o }: { o: EngineOverview }) {
  if (!o.missions.length) return <EmptyState icon={Workflow} title="Nenhuma missão ainda" description="Abra um projeto diagnosticado e use a aba “Engenharia IA” → “Iniciar engenharia”. O plano de migração vira tarefas com agentes, dependências e aprovações." />;
  return (
    <Panel padding="none"><div className="x-table-wrap"><table className="x-table">
      <thead><tr><th>Missão</th><th>Projeto</th><th>Modalidade</th><th>Estado</th><th>Progresso</th><th>Atualizada</th></tr></thead>
      <tbody>{o.missions.map((m) => {
        const done = (m.tasks.done ?? 0) + (m.tasks.skipped ?? 0);
        return (
          <tr key={m.id} className="cursor-pointer hover:bg-[color:var(--color-surface-2)]" onClick={() => nav.project(m.projectSlug, 'agents')}>
            <td className="font-medium">#{m.id} {m.title}</td><td>{m.projectName}</td>
            <td><Chip title={MODE[m.mode]?.hint}>{MODE[m.mode]?.label ?? m.mode}</Chip></td>
            <td><Chip tone={MISSION_STATE[m.state].tone}>{MISSION_STATE[m.state].label}</Chip></td>
            <td className="tabular-nums text-[12px]">{done}/{m.total} · {m.tasks.awaiting_approval ?? 0} aguardando · {m.tasks.blocked ?? 0} bloqueada(s)</td>
            <td className="text-[12px] whitespace-nowrap" title={dateTime(m.updatedAt)}>{ago(m.updatedAt)}</td>
          </tr>
        );
      })}</tbody>
    </table></div></Panel>
  );
}

function AgentsTab({ o, onChanged }: { o: EngineOverview; onChanged: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (r: AgentRole, value: string) => {
    const [providerId, ...rest] = value.split('::');
    const res = await api.put(`/api/engine/assignments/${r.id}`, value ? { providerId, modelRef: rest.join('::'), enabled: true } : { providerId: null, modelRef: null, enabled: true });
    setMsg(res.ok ? `Modelo do papel “${r.short}” salvo.` : res.message); if (res.ok) onChanged();
  };
  return (
    <div className="space-y-6">
      <Panel>
        <h3 className="text-[13.5px] font-semibold mb-3">Modalidades da equipe</h3>
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
          {(['economico', 'inteligente', 'potencia'] as const).map((m) => (
            <div key={m} className="x-panel p-3">
              <div className="font-semibold text-[13px]">{MODE[m].label} <span className="text-[11px] font-normal text-[color:var(--color-text-subtle)]">· {o.groups[m].length} sessões</span></div>
              <p className="text-[11.5px] text-[color:var(--color-text-muted)] mb-2">{MODE[m].hint}</p>
              <ol className="text-[11.5px] space-y-0.5">{o.groups[m].map((g, i) => <li key={i}><span className="text-[color:var(--color-text-subtle)]">{i + 1}.</span> {g.map((id) => o.roles.find((r) => r.id === id)!.short).join(' + ')}</li>)}</ol>
            </div>
          ))}
          <div className="x-panel p-3"><div className="font-semibold text-[13px]">{MODE.personalizado.label}</div><p className="text-[11.5px] text-[color:var(--color-text-muted)]">{MODE.personalizado.hint} Configurado ao iniciar cada missão. Papéis sem tarefa nunca são executados.</p></div>
        </div>
      </Panel>
      {msg && <div className="x-panel p-3 text-[12.5px] flex items-center gap-2"><CheckCircle2 size={14} className="text-[color:var(--color-ok)]" />{msg}</div>}
      {!o.models.length && <div className="x-panel p-3 text-[12.5px] text-[color:var(--color-text-muted)]">Nenhum catálogo consultado. Configure um provedor na aba <strong>Provedores</strong> e consulte o catálogo real para escolher modelos — o XImport não mantém lista fixa de modelos.</div>}
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))' }}>
        {o.roles.map((r, i) => {
          const a = o.assignments.find((x) => x.roleId === r.id);
          return (
            <div key={r.id} className="x-panel p-4 flex flex-col gap-2">
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, var(--color-cat-${(i % 8) + 1}) 16%, transparent)` }}><Bot size={17} style={{ color: `var(--color-cat-${(i % 8) + 1})` }} /></span>
                <div className="min-w-0"><div className="font-semibold text-[13.5px]">{String(i + 1).padStart(2, '0')} · {r.name}</div><div className="text-[11.5px] text-[color:var(--color-text-muted)]">{r.mission}</div></div>
              </div>
              <ul className="text-[11.5px] text-[color:var(--color-text-muted)] list-disc pl-4">{r.responsibilities.map((x) => <li key={x}>{x}</li>)}</ul>
              <div className="flex flex-wrap gap-1">{r.tools.map((t) => <Chip key={t} tone={t === 'write:workcopy' || t === 'exec:sandbox' ? 'warn' : 'muted'} title={t === 'write:workcopy' || t === 'exec:sandbox' ? 'Bloqueada até o sandbox ser aprovado (D5)' : undefined}>{TOOL[t]}</Chip>)}</div>
              <div className="text-[11px] text-[color:var(--color-text-subtle)]"><strong>Entradas:</strong> {r.inputs.join('; ')}<br /><strong>Entregáveis:</strong> {r.deliverables.join('; ')}</div>
              <label className="text-[11px] text-[color:var(--color-text-subtle)] mt-1">Modelo (catálogo real)
                <select className="x-input w-full mt-1" disabled={!o.models.length} value={a?.modelRef ? `${a.providerId}::${a.modelRef}` : ''} onChange={(e) => void save(r, e.target.value)}>
                  <option value="">{o.models.length ? 'Automático pela modalidade' : 'Sem catálogo'}</option>
                  {o.models.map((m) => <option key={m.providerId + m.modelRef} value={`${m.providerId}::${m.modelRef}`}>{m.label} · {m.modelRef}{m.info.capabilities.includes('tools') ? '' : ' (sem ferramentas)'}</option>)}
                </select>
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProvidersTab({ o, onChanged }: { o: EngineOverview; onChanged: () => void }) {
  const cur = o.providers.find((p) => p.id === 'opencode');
  const [label, setLabel] = useState(cur?.label ?? 'OpenCode dedicado');
  const [baseUrl, setBaseUrl] = useState(cur?.baseUrl ?? '');
  const [authEnv, setAuthEnv] = useState(cur?.authEnv ?? '');
  const [busy, setBusy] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy('save'); setErr(null); setMsg(null);
    const r = await api.put('/api/engine/providers', { id: 'opencode', kind: 'opencode', label, baseUrl, authEnv: authEnv || null, enabled: true });
    setBusy(null); if (r.ok) { setMsg('Provedor salvo.'); onChanged(); } else setErr(r.message);
  };
  const catalog = async () => {
    setBusy('cat'); setErr(null); setMsg(null);
    const r = await api.post<{ models: number }>('/api/engine/providers/opencode/catalog');
    setBusy(null); if (r.ok) { setMsg(`Catálogo consultado: ${r.data.models} modelo(s) de chat.`); onChanged(); } else setErr(r.message);
  };
  return (
    <div className="grid xl:grid-cols-2 gap-6">
      <Panel>
        <h3 className="text-[13.5px] font-semibold mb-1 flex items-center gap-2"><PlugZap size={14} className="text-[color:var(--color-cat-6)]" /> OpenCode (motor headless)</h3>
        <p className="text-[12px] text-[color:var(--color-text-muted)] mb-4 leading-relaxed">Aponte para uma instância OpenCode <strong>dedicada ao XImport</strong>, com as suas próprias credenciais de provedores de IA. Nunca use assinaturas pessoais como backend de produto. Nesta versão o XImport apenas <strong>consulta o catálogo</strong> (GET /api/model); não cria sessões nem consome créditos.</p>
        <div className="flex flex-col gap-3">
          <Field label="Nome"><TextInput value={label} onChange={setLabel} /></Field>
          <Field label="URL base" hint="Ex.: http://127.0.0.1:4096 (servidor OpenCode dedicado). Sem usuário/senha na URL."><TextInput value={baseUrl} onChange={setBaseUrl} placeholder="http://127.0.0.1:4096" /></Field>
          <Field label="Variável de ambiente com o token (opcional)" hint="Somente o NOME da variável definida no servidor do XImport. O valor nunca é gravado."><TextInput value={authEnv} onChange={(v) => setAuthEnv(v.toUpperCase())} placeholder="XIMPORT_OPENCODE_TOKEN" /></Field>
          <div className="flex flex-wrap gap-2"><Button variant="primary" loading={busy === 'save'} disabled={!baseUrl} onClick={() => void save()}>Salvar</Button><Button loading={busy === 'cat'} disabled={!cur} onClick={() => void catalog()}>Consultar catálogo real</Button></div>
          {msg && <p className="text-[12px] text-[color:var(--color-ok)]">{msg}</p>}{err && <ErrorBox>{err}</ErrorBox>}
          {cur && <p className="text-[11.5px] text-[color:var(--color-text-subtle)]">Última consulta: {cur.lastCheckAt ? `${dateTime(cur.lastCheckAt)} — ${cur.lastStatus}` : 'nunca'}</p>}
        </div>
      </Panel>
      <Panel padding="none">
        <div className="p-4 border-b border-[color:var(--color-line)]"><h3 className="text-[13.5px] font-semibold">Catálogo consultado ({o.models.length})</h3><p className="text-[11.5px] text-[color:var(--color-text-muted)]">Somente modelos informados pelo provedor. Outros provedores (APIs diretas) exigem aprovação de credenciais.</p></div>
        {o.models.length === 0 ? <p className="p-4 text-[12px] text-[color:var(--color-text-muted)]">Vazio.</p> : (
          <div className="x-table-wrap max-h-[420px]"><table className="x-table"><thead><tr><th>Modelo</th><th>Capacidades</th><th>Custo</th><th>Contexto</th></tr></thead>
            <tbody>{o.models.map((m) => <tr key={m.providerId + m.modelRef}><td><div className="font-medium">{m.label}</div><div className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)]">{m.modelRef}</div></td>
              <td><div className="flex flex-wrap gap-1">{m.info.capabilities.map((c) => <Chip key={c}>{c === 'tools' ? 'ferramentas' : c === 'reasoning' ? 'raciocínio' : c === 'long_context' ? 'contexto longo' : c}</Chip>)}</div></td>
              <td>{m.info.costTier ? <Chip tone={m.info.costTier === 'high' ? 'warn' : 'muted'}>{m.info.costTier === 'high' ? 'Alto' : m.info.costTier === 'medium' ? 'Médio' : 'Baixo'}</Chip> : '—'}</td>
              <td className="tabular-nums text-[12px]">{m.info.contextTokens ? `${Math.round(m.info.contextTokens / 1000)}k` : '—'}</td></tr>)}</tbody></table></div>
        )}
      </Panel>
    </div>
  );
}
