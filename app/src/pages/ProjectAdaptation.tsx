import { useCallback, useEffect, useState } from 'react';
import { Boxes, CheckCircle2, AlertTriangle, XCircle, Server, Rocket, Undo2, FileDiff, Play, FlaskConical, ShieldCheck } from 'lucide-react';
import type { AdaptationOverview, AdaptationDiff, SandboxJobItem, ReadinessCheck } from '../../../api/contract.ts';
import { Panel, Chip, Button, ErrorBox, Field, TextInput, LoadingDots, EmptyState } from '../components/ui';
import { api } from '../lib/api';
import { ago, dateTime } from '../lib/format';

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'brand';
const CHECK: Record<ReadinessCheck['status'], { tone: Tone; icon: typeof CheckCircle2 }> = { ok: { tone: 'ok', icon: CheckCircle2 }, warn: { tone: 'warn', icon: AlertTriangle }, block: { tone: 'bad', icon: XCircle } };
const STATE: Record<SandboxJobItem['state'], { label: string; tone: Tone }> = {
  awaiting_approval: { label: 'Aguardando aprovação', tone: 'warn' }, queued: { label: 'Na fila do executor', tone: 'info' }, running: { label: 'Executando', tone: 'brand' },
  succeeded: { label: 'Concluído', tone: 'ok' }, failed: { label: 'Falhou', tone: 'bad' }, rejected: { label: 'Rejeitado', tone: 'muted' }, cancelled: { label: 'Cancelado', tone: 'muted' },
};
const KIND = { build: 'Build + testes', deploy: 'Implantação', rollback: 'Rollback' } as const;

export function ProjectAdaptation({ slug, initial }: { slug: string; initial?: AdaptationOverview }) {
  const [o, setO] = useState<AdaptationOverview | null>(initial ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const base = `/api/projects/${encodeURIComponent(slug)}`;
  const load = useCallback(async () => { const r = await api.get<AdaptationOverview>(`${base}/adaptation`); if (r.ok) { setO(r.data); setErr(null); } else setErr(r.message); }, [base]);
  useEffect(() => { void load(); }, [load]);
  const busy = !!o?.jobs.some((j) => j.state === 'queued' || j.state === 'running');
  useEffect(() => { if (!busy) return; const t = setInterval(() => void load(), 4000); return () => clearInterval(t); }, [busy, load]);
  const act = async (path: string, body: unknown = {}) => { setMsg(null); const r = await api.post<{ state?: string }>(path, body); if (!r.ok) setMsg(r.message); await load(); };

  if (!o) return err ? <ErrorBox>{err}</ErrorBox> : <Panel><LoadingDots label="Carregando adaptação" /></Panel>;
  const rd = o.readiness;
  return (
    <div className="space-y-6">
      <Panel>
        <h2 className="text-[14px] font-semibold flex items-center gap-2"><ShieldCheck size={14} className="text-[color:var(--color-ok)]" /> Adaptação, build isolado e implantação controlada</h2>
        <p className="text-[12px] text-[color:var(--color-text-muted)] mt-2">O original nunca é alterado: cada adaptação gera uma versão independente e imutável. O build e a implantação rodam <b>somente</b> no executor separado (Podman rootless, sem rede, sem socket Docker), na VM de homologação. <b>Simulação</b> mostra os comandos exatos sem executar; <b>execução real</b> exige aprovação de um administrador. Uma etapa só conta como concluída quando o executor verifica as evidências.</p>
        <div className={`x-panel p-2.5 mt-3 text-[12px] flex gap-2 items-start ${o.runner.connected && o.runner.rootless ? '' : 'border-[color:var(--color-warn)]'}`}>
          <Server size={14} className={`mt-0.5 ${o.runner.connected && o.runner.rootless ? 'text-[color:var(--color-ok)]' : 'text-[color:var(--color-warn)]'}`} />
          <span>{o.runner.connected ? `Executor conectado (v${o.runner.version}, Podman ${o.runner.podman ?? '—'}, rootless: ${o.runner.rootless ? 'sim' : 'não'}) · visto ${ago(o.runner.lastSeen!)}.` : 'Executor indisponível.'} {o.runner.reason}</span>
        </div>
        {msg && <div className="mt-3"><ErrorBox>{msg}</ErrorBox></div>}
      </Panel>

      <div className="grid xl:grid-cols-2 gap-6">
        <Panel>
          <h3 className="text-[14px] font-semibold flex items-center gap-2 mb-1"><Boxes size={14} /> Prontidão (versão #{o.snapshotId ?? '—'})</h3>
          {!rd ? <p className="text-[12px] text-[color:var(--color-text-muted)]">Projeto sem versão importada.</p> : <>
            <p className="text-[12px] mb-3">{rd.supported ? <Chip tone="ok">Stack de referência: aplicação web estática</Chip> : <Chip tone="bad">Fora da stack de referência desta versão</Chip>}</p>
            <ul className="space-y-1.5 text-[12.5px]">{rd.checks.map((c) => { const I = CHECK[c.status].icon; return (
              <li key={c.id} className="flex gap-2"><I size={14} className={`mt-0.5 shrink-0 text-[color:var(--color-${c.status === 'ok' ? 'ok' : c.status === 'warn' ? 'warn' : 'bad'})]`} /><span><b>{c.label}.</b> <span className="text-[color:var(--color-text-muted)]">{c.detail}</span></span></li>); })}</ul>
          </>}
        </Panel>
        {rd && <NewAdaptation base={base} env={rd.publicEnv} disabled={!rd.supported} onDone={load} onError={setMsg} />}
      </div>

      {o.release && (
        <Panel>
          <h3 className="text-[14px] font-semibold flex items-center gap-2"><Rocket size={14} className="text-[color:var(--color-ok)]" /> Em homologação</h3>
          <p className="text-[12.5px] mt-2">A VM serve o artefato <span className="x-mono">{o.release.artifactHash.slice(0, 12)}</span> em <span className="x-mono">{o.release.url}</span> (somente loopback da VM; acesse por túnel SSH) · job #{o.release.jobId} · {dateTime(o.release.at)}.</p>
          <div className="mt-2"><Button variant="ghost" onClick={() => void act(`${base}/jobs`, { adaptationId: o.adaptations[0]?.id, kind: 'rollback', mode: 'apply' })}><Undo2 size={13} /> Solicitar rollback para a release anterior</Button></div>
        </Panel>
      )}

      <Panel padding="none">
        <div className="p-4 border-b border-[color:var(--color-line)]"><h3 className="text-[14px] font-semibold">Versões adaptadas ({o.adaptations.length})</h3></div>
        {!o.adaptations.length ? <div className="p-4"><EmptyState icon={Boxes} title="Nenhuma versão adaptada" description="Gere uma versão adaptada a partir da versão atual. O original permanece intacto." /></div> : (
          <ul className="divide-y divide-[color:var(--color-line-soft)]">{o.adaptations.map((a) => <AdaptationRow key={a.id} base={base} a={a} jobs={o.jobs.filter((j) => j.adaptationId === a.id)} act={act} />)}</ul>
        )}
      </Panel>
    </div>
  );
}

function NewAdaptation({ base, env, disabled, onDone, onError }: { base: string; env: string[]; disabled: boolean; onDone: () => Promise<void>; onError: (m: string) => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const submit = async () => {
    setSending(true);
    const publicEnv = Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim() !== ''));
    const r = await api.post(`${base}/adaptations`, { publicEnv });
    setSending(false);
    if (!r.ok) onError(r.message); else await onDone();
  };
  return (
    <Panel>
      <h3 className="text-[14px] font-semibold flex items-center gap-2 mb-3"><Play size={14} /> Gerar versão adaptada</h3>
      <p className="text-[12px] text-[color:var(--color-text-muted)] mb-3">Transformações determinísticas (sem IA): remove scripts e plugins da plataforma de origem, grava as variáveis <b>públicas</b> informadas e um relatório. Segredos nunca são aceitos aqui.</p>
      {env.map((n) => <Field key={n} label={n} hint="Pública: vai para o navegador."><TextInput value={vals[n] ?? ''} onChange={(v) => setVals({ ...vals, [n]: v })} /></Field>)}
      <Button disabled={disabled || sending} onClick={() => void submit()}>{sending ? 'Gerando…' : 'Gerar versão adaptada'}</Button>
    </Panel>
  );
}

function AdaptationRow({ base, a, jobs, act }: { base: string; a: AdaptationOverview['adaptations'][number]; jobs: SandboxJobItem[]; act: (p: string, b?: unknown) => Promise<void> }) {
  const [diff, setDiff] = useState<AdaptationDiff | null>(null);
  const toggleDiff = async () => { if (diff) return setDiff(null); const r = await api.get<AdaptationDiff>(`${base}/adaptations/${a.id}/diff`); if (r.ok) setDiff(r.data); };
  const req = (kind: 'build' | 'deploy', mode: 'simulate' | 'apply', buildJobId?: number) => act(`${base}/jobs`, { adaptationId: a.id, kind, mode, ...(buildJobId ? { buildJobId } : {}) });
  return (
    <li className="p-4">
      <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">Adaptação #{a.id}</span><span className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)]">{a.contentHash.slice(0, 12)}</span><Chip>da versão #{a.snapshotId}</Chip><span className="text-[11px] text-[color:var(--color-text-subtle)]">{ago(a.createdAt)} · {a.createdBy}</span></div>
      <ul className="mt-2 text-[12px] space-y-0.5">{a.changes.map((c) => <li key={c.file}><span className="x-mono">{c.file}</span> <Chip tone={c.action === 'added' ? 'ok' : c.action === 'removed' ? 'bad' : 'info'}>{c.action === 'added' ? 'adicionado' : c.action === 'removed' ? 'removido' : 'modificado'}</Chip> <span className="text-[color:var(--color-text-muted)]">{c.reason}</span></li>)}</ul>
      <div className="flex flex-wrap gap-2 mt-3">
        <Button variant="ghost" onClick={() => void toggleDiff()}><FileDiff size={13} /> {diff ? 'Ocultar alterações' : 'Ver o que mudou'}</Button>
        <Button variant="ghost" onClick={() => void req('build', 'simulate')}><FlaskConical size={13} /> Simular build</Button>
        <Button onClick={() => void req('build', 'apply')}>Solicitar build real</Button>
      </div>
      {diff && <div className="mt-3 space-y-3">{diff.files.map((f) => (
        <div key={f.file} className="x-panel p-2"><div className="text-[12px] font-semibold mb-1 x-mono">{f.file}</div>
          <pre className="text-[11px] x-mono overflow-auto max-h-[300px]">{f.lines.map((l, i) => <div key={i} className={l.op === '+' ? 'text-[color:var(--color-ok)]' : l.op === '-' ? 'text-[color:var(--color-bad)]' : 'text-[color:var(--color-text-muted)]'}>{l.op} {l.text}</div>)}</pre></div>
      ))}</div>}
      {jobs.length > 0 && <ul className="mt-3 space-y-2">{jobs.map((j) => <JobRow key={j.id} base={base} j={j} act={act} onDeploy={(mode) => void req('deploy', mode, j.id)} />)}</ul>}
    </li>
  );
}

function JobRow({ base, j, act, onDeploy }: { base: string; j: SandboxJobItem; act: (p: string, b?: unknown) => Promise<void>; onDeploy: (mode: 'simulate' | 'apply') => void }) {
  const r = j.result;
  return (
    <li className="x-panel p-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-2"><b>#{j.id} {KIND[j.kind]}</b><Chip tone={j.mode === 'apply' ? 'brand' : 'muted'}>{j.mode === 'apply' ? 'Execução real' : 'Simulação'}</Chip><Chip tone={STATE[j.state].tone}>{STATE[j.state].label}</Chip>
        {j.state === 'succeeded' && <Chip tone={j.verified ? 'ok' : 'muted'} title="Verificado pelo executor (saídas, hashes, health check)">{j.verified ? 'Verificado' : 'Não verificado'}</Chip>}
        <span className="text-[11px] text-[color:var(--color-text-subtle)]">{j.requestedBy} · {ago(j.createdAt)}{j.decidedBy ? ` · decidido por ${j.decidedBy}` : ''}</span></div>
      {r && <p className="mt-1">{r.summary}</p>}
      {r && r.phases.length > 0 && <table className="mt-2 text-[11.5px] w-full"><tbody>{r.phases.map((p) => (
        <tr key={p.name} className="align-top"><td className="pr-2 font-semibold whitespace-nowrap">{p.name}</td><td className="pr-2 whitespace-nowrap">{p.simulated ? 'simulado' : `exit ${p.exitCode}${p.timedOut ? ' · tempo esgotado' : ''} · ${(p.durationMs / 1000).toFixed(1)} s`}</td>
          <td className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)] x-break">{p.simulated ? `podman ${p.argv.join(' ')}` : <a className="underline" href={`${base}/jobs/${j.id}/logs/${encodeURIComponent(p.name)}`} target="_blank" rel="noreferrer">log (sha256 {p.logSha256?.slice(0, 10)})</a>}</td></tr>
      ))}</tbody></table>}
      {r && r.checks.length > 0 && <ul className="mt-2 space-y-0.5 text-[11.5px]">{r.checks.map((c) => <li key={c.id} className="flex gap-1.5">{c.ok ? <CheckCircle2 size={12} className="mt-0.5 text-[color:var(--color-ok)]" /> : <XCircle size={12} className="mt-0.5 text-[color:var(--color-bad)]" />}<span><b>{c.id}</b>: {c.detail}</span></li>)}</ul>}
      {r?.evidenceSha256 && <p className="mt-1 text-[10.5px] x-mono text-[color:var(--color-text-subtle)]">evidência sha256 {r.evidenceSha256}</p>}
      <div className="flex flex-wrap gap-2 mt-2">
        {j.state === 'awaiting_approval' && <><Button onClick={() => void act(`${base}/jobs/${j.id}/decision`, { approve: true })}>Aprovar execução real</Button><Button variant="ghost" onClick={() => void act(`${base}/jobs/${j.id}/decision`, { approve: false })}>Rejeitar</Button></>}
        {(j.state === 'awaiting_approval' || j.state === 'queued') && <Button variant="ghost" onClick={() => void act(`${base}/jobs/${j.id}/cancel`)}>Cancelar</Button>}
        {j.kind === 'build' && j.mode === 'apply' && j.state === 'succeeded' && j.verified && <><Button variant="ghost" onClick={() => onDeploy('simulate')}>Simular implantação</Button><Button onClick={() => onDeploy('apply')}><Rocket size={13} /> Solicitar implantação em homologação</Button></>}
      </div>
    </li>
  );
}
