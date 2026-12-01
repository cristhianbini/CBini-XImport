import { useCallback, useEffect, useState } from 'react';
import { Sparkles, GitCompare, Flag, ShieldCheck, Paperclip, AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react';
import type { EvolutionOverview, SnapshotDiffView, TeamMode, BaselineKind } from '../../../api/contract.ts';
import { Panel, Chip, Button, ErrorBox, Modal, Field, TextInput, LoadingDots, EmptyState } from '../components/ui';
import { api } from '../lib/api';
import { ago, dateTime } from '../lib/format';
import { MODE } from '../lib/labels';
import { MissionView } from './ProjectEngineering';

const KIND: Record<BaselineKind, { label: string; tone: 'ok' | 'warn' | 'info' | 'muted' | 'brand' }> = {
  imported: { label: 'Importado', tone: 'muted' }, adapted: { label: 'Adaptado', tone: 'info' }, homologated: { label: 'Homologado', tone: 'warn' },
  published: { label: 'Publicado', tone: 'ok' }, development: { label: 'Desenvolvimento', tone: 'brand' },
};
const REQ_STATE: Record<string, { label: string; tone: 'ok' | 'warn' | 'info' | 'muted' | 'brand' | 'bad' }> = {
  planned: { label: 'Planejada', tone: 'info' }, in_progress: { label: 'Em andamento', tone: 'brand' }, completed: { label: 'Concluída', tone: 'ok' }, rejected: { label: 'Recusada', tone: 'muted' }, cancelled: { label: 'Cancelada', tone: 'muted' },
};
const FLOW = ['Solicitação', 'Análise', 'Planejamento', 'Aprovação', 'Desenvolvimento isolado', 'Testes', 'Preview', 'Aprovação humana', 'Atualização controlada', 'Validação'];

export function ProjectEvolution({ slug }: { slug: string }) {
  const [o, setO] = useState<EvolutionOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [openMission, setOpenMission] = useState<number | null>(null);
  const [mark, setMark] = useState(false);
  const load = useCallback(async () => { const r = await api.get<EvolutionOverview>(`/api/projects/${encodeURIComponent(slug)}/evolution`); if (r.ok) setO(r.data); else setErr(r.message); }, [slug]);
  useEffect(() => { void load(); }, [load]);
  if (!o) return err ? <ErrorBox>{err}</ErrorBox> : <Panel><LoadingDots label="Carregando evolução" /></Panel>;
  const div = o.defaultDivergence;

  return (
    <div className="space-y-6">
      <Panel>
        <h2 className="text-[14px] font-semibold flex items-center gap-2"><ShieldCheck size={14} className="text-[color:var(--color-ok)]" /> Engenharia Evolutiva — a produção nunca é alterada diretamente</h2>
        <ol className="flex flex-wrap gap-x-1.5 gap-y-1 mt-3 text-[11.5px]">{FLOW.map((f, i) => <li key={f} className="flex items-center gap-1.5"><span className="x-chip">{i + 1}. {f}</span>{i < FLOW.length - 1 && <span className="text-[color:var(--color-text-subtle)]">→</span>}</li>)}</ol>
        <p className="text-[12px] text-[color:var(--color-text-muted)] mt-3">Solicitações viram missões planejadas com aprovações. Build isolado, testes e implantação em homologação ficam na aba “Adaptação e implantação” (executor separado na VM, com aprovação). A edição de código por agentes de IA continua desativada até autorização.</p>
      </Panel>

      <div className="grid xl:grid-cols-2 gap-6">
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-[14px] font-semibold flex items-center gap-2"><Flag size={14} className="text-[color:var(--color-cat-4)]" /> Linha de vida das versões</h3>
            <Button onClick={() => setMark(true)}>Registrar marco</Button>
          </div>
          <div className={`x-panel p-2.5 mb-3 text-[12px] flex gap-2 ${div.status === 'diverged' ? 'border-[color:var(--color-warn)]' : ''}`}>
            {div.status === 'aligned' ? <CheckCircle2 size={14} className="mt-0.5 text-[color:var(--color-ok)]" /> : div.status === 'diverged' ? <AlertTriangle size={14} className="mt-0.5 text-[color:var(--color-warn)]" /> : <HelpCircle size={14} className="mt-0.5 text-[color:var(--color-info)]" />}
            <span>{div.message}</span>
          </div>
          <ul className="space-y-1.5 text-[12.5px] max-h-[260px] overflow-auto">{o.baselines.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2"><Chip tone={KIND[b.kind].tone}>{KIND[b.kind].label}</Chip><span>versão #{b.snapshotId}</span><span className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)]">{b.contentHash.slice(0, 10)}</span>
              <span className="text-[11px] text-[color:var(--color-text-subtle)]" title={dateTime(b.recordedAt)}>{b.source === 'operator' ? 'registrado manualmente' : b.source === 'import' ? 'automático' : 'implantação'} · {ago(b.recordedAt)}</span>{b.notes && <span className="w-full text-[11.5px] text-[color:var(--color-text-muted)] pl-1">{b.notes}</span>}</li>
          ))}</ul>
        </Panel>
        <ComparePanel slug={slug} o={o} />
      </div>

      <NewRequest slug={slug} o={o} onCreated={async (mid) => { await load(); setOpenMission(mid); }} />

      <Panel padding="none">
        <div className="p-4 border-b border-[color:var(--color-line)]"><h3 className="text-[14px] font-semibold">Solicitações ({o.requests.length})</h3></div>
        {!o.requests.length ? <div className="p-4"><EmptyState icon={Sparkles} title="Nenhuma solicitação" description="Descreva em linguagem natural o que precisa mudar: correção, melhoria visual, nova função, desempenho, segurança, banco de dados…" /></div> : (
          <ul className="divide-y divide-[color:var(--color-line-soft)]">{o.requests.map((r) => (
            <li key={r.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">#{r.id} {r.title}</span><Chip>{r.categoryLabel}</Chip><Chip tone={REQ_STATE[r.state].tone}>{REQ_STATE[r.state].label}</Chip>
                {r.priority !== 'normal' && <Chip tone={r.priority === 'critical' || r.priority === 'high' ? 'bad' : 'muted'}>{r.priority === 'critical' ? 'Crítica' : r.priority === 'high' ? 'Alta' : 'Baixa'}</Chip>}
                <span className="text-[11px] text-[color:var(--color-text-subtle)]">{ago(r.createdAt)} · {r.createdBy}</span></div>
              <p className="text-[12.5px] text-[color:var(--color-text-muted)] mt-1 whitespace-pre-wrap x-break">{r.description}</p>
              {r.divergence.status !== 'aligned' && <p className="text-[11.5px] text-[color:var(--color-warn)] mt-1">{r.divergence.message}</p>}
              <div className="flex flex-wrap gap-2 mt-2">
                {r.missionId && <Button variant="ghost" onClick={() => setOpenMission(openMission === r.missionId ? null : r.missionId)}>{openMission === r.missionId ? 'Ocultar missão' : 'Ver missão e tarefas'}</Button>}
                {['planned', 'in_progress'].includes(r.state) && <Button variant="ghost" onClick={() => void api.post(`/api/evolution/${r.id}/action`, { action: 'cancel' }).then(() => load())}>Cancelar</Button>}
              </div>
              {openMission === r.missionId && r.missionId && <div className="mt-3"><MissionView id={r.missionId} onChanged={() => void load()} /></div>}
            </li>
          ))}</ul>
        )}
      </Panel>
      {mark && <MarkBaseline slug={slug} o={o} onClose={() => setMark(false)} onDone={async () => { setMark(false); await load(); }} />}
    </div>
  );
}

function NewRequest({ slug, o, onCreated }: { slug: string; o: EvolutionOverview; onCreated: (missionId: number) => void }) {
  const [title, setTitle] = useState(''); const [desc, setDesc] = useState('');
  const [category, setCategory] = useState('bug'); const [priority, setPriority] = useState('normal');
  const [base, setBase] = useState<number | null>(o.defaultBaseId); const [mode, setMode] = useState<TeamMode>('economico');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setErr(null);
    const r = await api.post<{ missionId: number }>(`/api/projects/${encodeURIComponent(slug)}/evolution`, { title, description: desc, category, priority, baseBaselineId: base, mode });
    setBusy(false); if (r.ok) { setTitle(''); setDesc(''); onCreated(r.data.missionId); } else setErr(r.message);
  };
  return (
    <Panel>
      <h3 className="text-[14px] font-semibold flex items-center gap-2 mb-3"><Sparkles size={14} className="text-[color:var(--color-cat-8)]" /> Nova solicitação de evolução</h3>
      <div className="grid xl:grid-cols-2 gap-4">
        <div className="flex flex-col gap-3">
          <Field label="Título"><TextInput value={title} onChange={setTitle} placeholder="Ex.: Corrigir cálculo do frete" /></Field>
          <label className="flex flex-col gap-1.5 text-[13px]"><span className="font-medium text-[color:var(--color-text-muted)] text-[12px] tracking-wide uppercase">O que precisa mudar?</span>
            <textarea className="x-textarea text-[color:var(--color-text)] min-h-[130px]" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Descreva em linguagem natural: o comportamento atual, o esperado, onde acontece, exemplos…" /></label>
          <div className="flex items-center gap-2 text-[11.5px] text-[color:var(--color-text-subtle)]"><Paperclip size={12} /> Anexos (imagens, documentos, logs, evidências de erro): disponível em versão futura.</div>
        </div>
        <div className="flex flex-col gap-3">
          <label className="text-[12px] text-[color:var(--color-text-muted)]">Categoria<select className="x-input w-full mt-1" value={category} onChange={(e) => setCategory(e.target.value)}>{Object.entries(o.categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="text-[12px] text-[color:var(--color-text-muted)]">Prioridade<select className="x-input w-full mt-1" value={priority} onChange={(e) => setPriority(e.target.value)}><option value="low">Baixa</option><option value="normal">Normal</option><option value="high">Alta</option><option value="critical">Crítica</option></select></label>
          <label className="text-[12px] text-[color:var(--color-text-muted)]">Versão-base (de onde a mudança parte)<select className="x-input w-full mt-1" value={base ?? ''} onChange={(e) => setBase(Number(e.target.value) || null)}>{o.baselines.map((b) => <option key={b.id} value={b.id}>{KIND[b.kind].label} · versão #{b.snapshotId} · {dateTime(b.recordedAt)}</option>)}</select></label>
          <label className="text-[12px] text-[color:var(--color-text-muted)]">Equipe<select className="x-input w-full mt-1" value={mode} onChange={(e) => setMode(e.target.value as TeamMode)}>{(['economico', 'inteligente', 'potencia'] as TeamMode[]).map((m) => <option key={m} value={m}>{MODE[m].label} — {MODE[m].hint}</option>)}</select></label>
          <p className="text-[11.5px] text-[color:var(--color-text-subtle)]">Somente os especialistas necessários para a categoria entram na missão.</p>
          {err && <ErrorBox>{err}</ErrorBox>}
          <Button variant="primary" loading={busy} disabled={!title.trim() || !desc.trim() || !base} onClick={() => void submit()}>Criar solicitação e planejar</Button>
        </div>
      </div>
    </Panel>
  );
}

function ComparePanel({ slug, o }: { slug: string; o: EvolutionOverview }) {
  const [from, setFrom] = useState(o.versions.at(-1)?.id ?? 0); const [to, setTo] = useState(o.versions[0]?.id ?? 0);
  const [d, setD] = useState<SnapshotDiffView | null>(null); const [err, setErr] = useState<string | null>(null);
  const run = async () => { setErr(null); const r = await api.get<SnapshotDiffView>(`/api/projects/${encodeURIComponent(slug)}/compare?from=${from}&to=${to}`); if (r.ok) setD(r.data); else setErr(r.message); };
  const opt = o.versions.map((v) => <option key={v.id} value={v.id}>#{v.id} · {v.contentHash.slice(0, 8)} · {dateTime(v.createdAt)}</option>);
  return (
    <Panel>
      <h3 className="text-[14px] font-semibold flex items-center gap-2 mb-3"><GitCompare size={14} className="text-[color:var(--color-cat-2)]" /> Comparar versões</h3>
      <div className="flex flex-wrap items-end gap-2 text-[12px]">
        <label>De<select className="x-input ml-1" value={from} onChange={(e) => setFrom(Number(e.target.value))}>{opt}</select></label>
        <label>Para<select className="x-input ml-1" value={to} onChange={(e) => setTo(Number(e.target.value))}>{opt}</select></label>
        <Button onClick={() => void run()}>Comparar</Button>
      </div>
      {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
      {d && (
        <div className="mt-3 text-[12px]">
          <div className="flex flex-wrap gap-2 mb-2"><Chip tone="ok">+{d.counts.added} adicionado(s)</Chip><Chip tone="bad">−{d.counts.removed} removido(s)</Chip><Chip tone="warn">~{d.counts.modified} alterado(s)</Chip><Chip>{d.unchanged} iguais</Chip></div>
          <div className="max-h-[200px] overflow-auto x-mono text-[11px] space-y-0.5">
            {d.added.map((f) => <div key={`a${f}`} className="text-[color:var(--color-ok)] x-break">+ {f}</div>)}
            {d.removed.map((f) => <div key={`r${f}`} className="text-[color:var(--color-bad)] x-break">− {f}</div>)}
            {d.modified.map((f) => <div key={`m${f}`} className="text-[color:var(--color-warn)] x-break">~ {f}</div>)}
          </div>
          <p className="text-[11px] text-[color:var(--color-text-subtle)] mt-2">Comparação por hash dos arquivos (metadados); o conteúdo não é exibido nem lido nesta tela.</p>
        </div>
      )}
    </Panel>
  );
}

function MarkBaseline({ slug, o, onClose, onDone }: { slug: string; o: EvolutionOverview; onClose: () => void; onDone: () => void }) {
  const [snap, setSnap] = useState(o.currentSnapshotId ?? o.versions[0]?.id ?? 0); const [kind, setKind] = useState<BaselineKind>('published'); const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => { const r = await api.post(`/api/projects/${encodeURIComponent(slug)}/baselines`, { snapshotId: snap, kind, ...(notes.trim() ? { notes: notes.trim() } : {}) }); if (r.ok) onDone(); else setErr(r.message); };
  return (
    <Modal title="Registrar marco do ciclo de vida" onClose={onClose} actions={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => void save()}>Registrar</Button></>}>
      <div className="flex flex-col gap-3">
        <label className="text-[12px]">Versão<select className="x-input w-full mt-1" value={snap} onChange={(e) => setSnap(Number(e.target.value))}>{o.versions.map((v) => <option key={v.id} value={v.id}>#{v.id} · {v.contentHash.slice(0, 10)} · {dateTime(v.createdAt)}</option>)}</select></label>
        <label className="text-[12px]">Marco<select className="x-input w-full mt-1" value={kind} onChange={(e) => setKind(e.target.value as BaselineKind)}>{(Object.keys(KIND) as BaselineKind[]).filter((k) => k !== 'imported').map((k) => <option key={k} value={k}>{KIND[k].label}</option>)}</select></label>
        <Field label="Observações (opcional)"><TextInput value={notes} onChange={setNotes} placeholder="Ex.: versão em produção desde 01/12" /></Field>
        <p className="text-[11.5px] text-[color:var(--color-text-subtle)]">É uma declaração do operador, registrada na auditoria. O XImport ainda não implanta versões; para que "publicado" corresponda à produção, importe o código que está realmente no ar como nova versão.</p>
        {err && <ErrorBox>{err}</ErrorBox>}
      </div>
    </Modal>
  );
}
