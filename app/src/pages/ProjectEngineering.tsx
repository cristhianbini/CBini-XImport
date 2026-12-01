import { useCallback, useEffect, useState } from 'react';
import { Play, Pause, XCircle, Workflow, BookOpen, Pencil, Lock, Clock, RotateCcw } from 'lucide-react';
import type { MissionDetail, MissionSummary, MissionTask, MemoryIndexItem, AgentRoleId, TeamMode } from '../../../api/contract.ts';
import { Panel, Chip, Button, EmptyState, ErrorBox, Modal, Field, TextInput, LoadingDots } from '../components/ui';
import { api } from '../lib/api';
import { ago, dateTime } from '../lib/format';
import { MISSION_STATE, MODE, TASK_STATE } from '../lib/labels';

const ROLE_SHORT: Record<AgentRoleId, string> = { analyst: 'Analista', architect: 'Arquiteto', database: 'Banco de dados', infrastructure: 'Infraestrutura', developer: 'Desenvolvedor', security: 'Segurança', quality: 'Qualidade', deployment: 'Implantação' };
const ROLE_IDS = Object.keys(ROLE_SHORT) as AgentRoleId[];

export function ProjectEngineering({ slug }: { slug: string }) {
  const [missions, setMissions] = useState<MissionSummary[] | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api.get<{ missions: MissionSummary[] }>(`/api/projects/${encodeURIComponent(slug)}/missions`);
    if (r.ok) { setMissions(r.data.missions); setSel((s) => s ?? r.data.missions[0]?.id ?? null); } else setErr(r.message);
  }, [slug]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-6">
      {err && <ErrorBox>{err}</ErrorBox>}
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-[14px] font-semibold flex items-center gap-2"><Workflow size={14} className="text-[color:var(--color-cat-5)]" /> Missões de engenharia</h2>
            <p className="text-[12px] text-[color:var(--color-text-muted)]">O plano de migração vira tarefas com agente responsável, dependências e aprovações. Execução por IA: indisponível nesta versão.</p></div>
          <Button variant="primary" icon={Play} onClick={() => setCreating(true)}>Iniciar engenharia</Button>
        </div>
        {missions && missions.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-4">{missions.map((m) => (
            <button key={m.id} type="button" onClick={() => setSel(m.id)} className={`x-chip ${sel === m.id ? 'x-chip-brand' : ''}`}>#{m.id} {m.kind === 'evolution' ? '✦ ' : ''}{m.title} · {MISSION_STATE[m.state].label}</button>
          ))}</div>
        )}
      </Panel>
      {missions === null && <Panel><LoadingDots label="Carregando missões" /></Panel>}
      {missions?.length === 0 && <EmptyState icon={Workflow} title="Nenhuma missão neste projeto" description="Inicie a engenharia para gerar as tarefas a partir do diagnóstico. A memória inicial do projeto é criada automaticamente." />}
      {sel !== null && <MissionView id={sel} onChanged={load} />}
      <MemoryPanel slug={slug} />
      {creating && <NewMission slug={slug} onClose={() => setCreating(false)} onCreated={async (id) => { setCreating(false); setSel(id); await load(); }} />}
    </div>
  );
}

function NewMission({ slug, onClose, onCreated }: { slug: string; onClose: () => void; onCreated: (id: number) => void }) {
  const [mode, setMode] = useState<TeamMode>('inteligente');
  const [title, setTitle] = useState('');
  const [custom, setCustom] = useState<Record<AgentRoleId, number>>({ analyst: 1, architect: 1, database: 1, infrastructure: 3, developer: 2, security: 3, quality: 2, deployment: 3 });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setBusy(true); setErr(null);
    const groups = [1, 2, 3, 4].map((g) => ROLE_IDS.filter((r) => custom[r] === g)).filter((g) => g.length);
    const r = await api.post<{ id: number }>(`/api/projects/${encodeURIComponent(slug)}/missions`, { mode, ...(title.trim() ? { title: title.trim() } : {}), ...(mode === 'personalizado' ? { customGroups: groups } : {}) });
    setBusy(false); if (r.ok) onCreated(r.data.id); else setErr(r.message);
  };
  return (
    <Modal title="Iniciar engenharia" onClose={onClose} actions={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={() => void create()}>Criar missão</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Título (opcional)"><TextInput value={title} onChange={setTitle} placeholder="Migração para infraestrutura própria" /></Field>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(MODE) as TeamMode[]).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`x-panel p-2.5 text-left ${mode === m ? 'border-[color:var(--color-brand)]' : ''}`}>
              <div className="text-[13px] font-semibold text-[color:var(--color-text)]">{MODE[m].label}</div><div className="text-[11px]">{MODE[m].hint}</div>
            </button>
          ))}
        </div>
        {mode === 'personalizado' && (
          <div className="grid grid-cols-2 gap-2 text-[12px]">{ROLE_IDS.map((r) => (
            <label key={r} className="flex items-center justify-between gap-2">{ROLE_SHORT[r]}
              <select className="x-input h-8" value={custom[r]} onChange={(e) => setCustom({ ...custom, [r]: Number(e.target.value) })}>{[1, 2, 3, 4].map((g) => <option key={g} value={g}>Sessão {g}</option>)}</select>
            </label>
          ))}</div>
        )}
        <p className="text-[11.5px] text-[color:var(--color-text-subtle)]">Nenhum agente é executado agora. Tarefas que alterariam ou executariam código ficam bloqueadas até o sandbox isolado ser aprovado.</p>
        {err && <ErrorBox>{err}</ErrorBox>}
      </div>
    </Modal>
  );
}

export function MissionView({ id, onChanged }: { id: number; onChanged: () => void }) {
  const [m, setM] = useState<MissionDetail | null>(null);
  const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  const [complete, setComplete] = useState<MissionTask | null>(null); const [evidence, setEvidence] = useState('');
  const load = useCallback(async () => { const r = await api.get<MissionDetail>(`/api/missions/${id}`); if (r.ok) setM(r.data); else setErr(r.message); }, [id]);
  useEffect(() => { setM(null); void load(); }, [load]);
  // Atualiza enquanto houver execução em andamento (eventos e consumo reais vindos do servidor).
  useEffect(() => { if (!m?.runs.some((r) => r.state === 'running')) return; const t = window.setTimeout(() => void load(), 2000); return () => window.clearTimeout(t); }, [m, load]);
  const act = async (key: string, action: string, extra: Record<string, string> = {}) => {
    setErr(null); const r = await api.post(`/api/missions/${id}/tasks/${key}/action`, { action, ...extra });
    if (r.ok) { await load(); onChanged(); } else setErr(r.message);
  };
  const mission = async (action: string) => { setErr(null); const r = await api.post(`/api/missions/${id}/action`, { action }); if (r.ok) { await load(); onChanged(); } else setErr(r.message); };
  const run = async () => { const r = await api.post(`/api/missions/${id}/run`); setInfo(r.ok ? 'Execução iniciada.' : r.message); };
  if (!m) return <Panel><LoadingDots label="Carregando missão" /></Panel>;
  const byKey = new Map(m.tasksList.map((t) => [t.key, t]));
  const closed = m.state === 'cancelled' || m.state === 'completed';

  return (
    <Panel padding="none">
      <div className="p-4 border-b border-[color:var(--color-line)] flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-semibold">#{m.id} {m.title}</h3>
          <div className="flex flex-wrap items-center gap-2 mt-1 text-[12px]"><Chip tone={MISSION_STATE[m.state].tone}>{MISSION_STATE[m.state].label}</Chip><Chip title={MODE[m.mode]?.hint}>{MODE[m.mode]?.label}</Chip><span className="text-[color:var(--color-text-subtle)]">criada {ago(m.createdAt)}</span></div>
        </div>
        {!closed && <div className="flex flex-wrap gap-2">
          <Button icon={Play} onClick={() => void run()} variant="ghost">Executar com IA</Button>
          {m.state === 'paused' ? <Button icon={RotateCcw} onClick={() => void mission('resume')}>Retomar</Button> : <Button icon={Pause} onClick={() => void mission('pause')}>Pausar</Button>}
          <Button icon={XCircle} onClick={() => void mission('cancel')}>Cancelar missão</Button>
        </div>}
      </div>
      <div className="px-4 pt-3"><div className="x-panel p-2.5 text-[12px] flex flex-wrap items-center gap-2">
        <Lock size={13} className={m.execution.enabled ? 'text-[color:var(--color-ok)]' : 'text-[color:var(--color-warn)]'} />
        <span>{m.execution.enabled ? 'Execução por IA habilitada para tarefas somente leitura.' : `Execução por IA indisponível: ${m.execution.reason ?? ''}`}</span>
        <Chip tone={m.execution.shareCode ? 'warn' : 'ok'} title="Política do projeto: o código-fonte só é enviado ao provedor com autorização do administrador">{m.execution.shareCode ? 'Código-fonte pode ser enviado' : 'Código-fonte não é enviado'}</Chip>
      </div></div>
      {m.runs.length > 0 && <div className="px-4 pt-3"><div className="x-panel p-2.5 text-[12px]"><div className="font-semibold mb-1">Execuções do motor</div>
        <ul className="space-y-1">{m.runs.slice(0, 6).map((r) => <li key={r.id} className="flex flex-wrap items-center gap-2"><span className="x-mono">#{r.id} {r.taskKey}</span><Chip tone={r.state === 'succeeded' ? 'ok' : r.state === 'running' ? 'info' : 'bad'}>{r.state}</Chip><span className="text-[color:var(--color-text-subtle)]">{r.modelRef} · {(r.tokensIn + r.tokensOut).toLocaleString('pt-BR')} tokens · US$ {r.costUsd.toFixed(3)}</span>
          {r.state === 'running' && <Button variant="ghost" onClick={() => void api.post(`/api/engine/runs/${r.id}/cancel`).then(() => load())}>Cancelar</Button>}{r.error && <span className="text-[color:var(--color-bad)] w-full">{r.error}</span>}</li>)}</ul></div></div>}
      {info && <div className="px-4 pt-3"><div className="x-panel p-2.5 text-[12px] flex gap-2"><Lock size={13} className="mt-0.5 text-[color:var(--color-warn)]" />{info}</div></div>}
      {err && <div className="px-4 pt-3"><ErrorBox>{err}</ErrorBox></div>}
      <div className="p-4 grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))' }}>
        {m.sessionsDetail.map((s) => (
          <div key={s.index} className="x-panel p-2.5 text-[12px]"><div className="font-semibold">Sessão {s.index}</div><div className="text-[color:var(--color-text-muted)]">{s.roles.map((r) => ROLE_SHORT[r]).join(' + ')}</div>
            <div className="text-[11px] text-[color:var(--color-text-subtle)] x-break">{s.modelRef ?? 'modelo automático (sem catálogo atribuído)'}</div></div>
        ))}
      </div>
      <div className="x-table-wrap"><table className="x-table">
        <thead><tr><th>Tarefa</th><th>Agente</th><th>Depende de</th><th>Estado</th><th className="w-px">Ações</th></tr></thead>
        <tbody>{m.tasksList.map((t) => {
          const depsOk = t.dependsOn.every((k) => ['done', 'skipped'].includes(byKey.get(k)?.state ?? ''));
          const st = TASK_STATE[t.state];
          return (
            <tr key={t.key}>
              <td className="min-w-[260px]"><div className="flex items-center gap-1.5 flex-wrap"><span className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)]">{t.key}</span><span className="font-medium">{t.title}</span>{t.requiresApproval && <Chip tone="brand" title="Exige aprovação humana"><Clock size={10} /> aprovação</Chip>}</div>
                <p className="text-[11.5px] text-[color:var(--color-text-muted)] mt-0.5">{t.description}</p>
                {t.blockedReason && <p className="text-[11.5px] text-[color:var(--color-warn)] mt-0.5">⛔ {t.blockedReason}</p>}
                {t.evidence && <p className="text-[11.5px] text-[color:var(--color-ok)] mt-0.5">Evidência: {t.evidence}</p>}</td>
              <td className="whitespace-nowrap text-[12px]">{ROLE_SHORT[t.role]}<div className="text-[10.5px] text-[color:var(--color-text-subtle)]">sessão {t.session}</div></td>
              <td className="x-mono text-[11px]">{t.dependsOn.length > 4 ? `${t.dependsOn.length} tarefas` : t.dependsOn.join(', ') || '—'}</td>
              <td><Chip tone={st.tone} title={st.hint}>{st.label}</Chip></td>
              <td><div className="flex gap-1 justify-end">
                {!closed && m.state !== 'paused' && <>
                  {t.state === 'pending' && t.requiresApproval && <Button variant="ghost" onClick={() => void act(t.key, 'request_approval')}>Pedir aprovação</Button>}
                  {(t.state === 'awaiting_approval' || (t.state === 'pending' && t.requiresApproval)) && <Button variant="ghost" onClick={() => void act(t.key, 'approve')}>Aprovar</Button>}
                  {t.state === 'awaiting_approval' && <Button variant="ghost" onClick={() => void act(t.key, 'reject')}>Recusar</Button>}
                  {m.execution.enabled && (t.state === 'approved' || (t.state === 'pending' && !t.requiresApproval)) && !t.tools.some((x) => x === 'write:workcopy' || x === 'exec:sandbox') && <Button variant="ghost" disabled={!depsOk || m.runs.some((r) => r.state === 'running')} onClick={() => void api.post(`/api/missions/${id}/tasks/${t.key}/run`).then((r) => { if (!r.ok) setErr(r.message); void load(); })}>Executar com IA</Button>}
                  {(t.state === 'approved' || (t.state === 'pending' && !t.requiresApproval)) && <Button variant="ghost" disabled={!depsOk} onClick={() => { setEvidence(''); setComplete(t); }}>Concluir</Button>}
                  {['pending', 'approved', 'awaiting_approval', 'blocked'].includes(t.state) && <Button variant="ghost" onClick={() => void act(t.key, 'skip')}>Pular</Button>}
                  {['done', 'skipped', 'cancelled', 'failed'].includes(t.state) && <Button variant="ghost" onClick={() => void act(t.key, 'reopen')}>Reabrir</Button>}
                </>}
              </div></td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <details className="p-4 border-t border-[color:var(--color-line)] text-[12px]"><summary className="cursor-pointer font-semibold">Journal da missão ({m.events.length})</summary>
        <ul className="mt-2 space-y-1">{m.events.map((e) => <li key={e.id} className="flex gap-2"><span className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)] whitespace-nowrap">{dateTime(e.at)}</span><span>{e.type}{e.taskKey ? ` · ${e.taskKey}` : ''} · {e.actor}</span></li>)}</ul>
      </details>
      {complete && (
        <Modal title={`Concluir ${complete.key} manualmente`} onClose={() => setComplete(null)} actions={<><Button onClick={() => setComplete(null)}>Cancelar</Button><Button variant="primary" disabled={!evidence.trim()} onClick={() => { const t = complete; setComplete(null); void act(t.key, 'complete_manual', { evidence: evidence.trim() }); }}>Registrar conclusão</Button></>}>
          <p className="mb-3">Registre a evidência do que foi feito (por você ou pela equipe). Ela fica no journal e na auditoria.</p>
          <Field label="Evidência"><TextInput value={evidence} onChange={setEvidence} autoFocus placeholder="Ex.: briefing revisado e aprovado em reunião" /></Field>
        </Modal>
      )}
    </Panel>
  );
}

function MemoryPanel({ slug }: { slug: string }) {
  const [docs, setDocs] = useState<MemoryIndexItem[] | null>(null);
  const [open, setOpen] = useState<{ doc: string; title: string; content: string; version: number; versions: { version: number; source: string; author: string; createdAt: string }[] } | null>(null);
  const [edit, setEdit] = useState(false); const [text, setText] = useState(''); const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => { const r = await api.get<{ docs: MemoryIndexItem[] }>(`/api/projects/${encodeURIComponent(slug)}/memory`); if (r.ok) setDocs(r.data.docs); }, [slug]);
  useEffect(() => { void load(); }, [load]);
  const view = async (doc: string, version?: number) => {
    const r = await api.get<NonNullable<typeof open>>(`/api/projects/${encodeURIComponent(slug)}/memory/${doc}${version ? `?version=${version}` : ''}`);
    if (r.ok) { setOpen(r.data); setText(r.data.content); setEdit(false); }
  };
  const save = async () => { setErr(null); const r = await api.put(`/api/projects/${encodeURIComponent(slug)}/memory/${open!.doc}`, { content: text }); if (r.ok) { await view(open!.doc); await load(); } else setErr(r.message); };
  const generate = async () => { const r = await api.post(`/api/projects/${encodeURIComponent(slug)}/memory/generate`); if (r.ok) await load(); else setErr(r.message); };
  const empty = docs?.every((d) => d.version === 0);
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div><h2 className="text-[14px] font-semibold flex items-center gap-2"><BookOpen size={14} className="text-[color:var(--color-cat-2)]" /> Memória de engenharia do projeto</h2>
          <p className="text-[12px] text-[color:var(--color-text-muted)]">Pertence ao projeto, não ao modelo. Cada edição é uma nova versão; documentos do projeto importado não entram como instrução.</p></div>
        {empty && <Button onClick={() => void generate()}>Gerar memória inicial</Button>}
      </div>
      {err && <ErrorBox>{err}</ErrorBox>}
      {docs && <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))' }}>{docs.map((d) => (
        <button key={d.doc} type="button" disabled={!d.version} onClick={() => void view(d.doc)} className="x-panel p-2.5 text-left disabled:opacity-50">
          <div className="text-[13px] font-semibold">{d.title}</div>
          <div className="text-[11px] text-[color:var(--color-text-subtle)]">{d.version ? `v${d.version} · ${d.source === 'deterministic' ? 'gerado' : d.source === 'operator' ? 'editado' : 'agente'} · ${ago(d.updatedAt)}` : 'ainda não gerado'}</div>
        </button>
      ))}</div>}
      {open && (
        <Modal title={`${open.title} — v${open.version}`} onClose={() => setOpen(null)} actions={edit ? <><Button onClick={() => setEdit(false)}>Descartar</Button><Button variant="primary" onClick={() => void save()}>Salvar como nova versão</Button></> : <Button icon={Pencil} onClick={() => setEdit(true)}>Editar</Button>}>
          <div className="flex flex-wrap gap-1 mb-2">{open.versions.map((v) => <button key={v.version} type="button" className={`x-chip ${v.version === open.version ? 'x-chip-brand' : ''}`} onClick={() => void view(open.doc, v.version)} title={`${v.source} · ${v.author} · ${dateTime(v.createdAt)}`}>v{v.version}</button>)}</div>
          {edit ? <textarea className="x-textarea w-full min-h-[320px] x-mono text-[12px] text-[color:var(--color-text)]" value={text} onChange={(e) => setText(e.target.value)} />
            : <pre className="x-mono text-[11.5px] whitespace-pre-wrap x-break max-h-[55vh] overflow-auto text-[color:var(--color-text)]">{open.content}</pre>}
        </Modal>
      )}
    </Panel>
  );
}
