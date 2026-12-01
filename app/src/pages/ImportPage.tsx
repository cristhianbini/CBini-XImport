import { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, Lock, ShieldCheck, FileArchive, CheckCircle2, XCircle, Circle, Loader2, FolderOpen, FileText, History, RefreshCw, Copy, GitBranch, Ban } from 'lucide-react';
import type { DuplicateCandidate, ImportAccepted, ImportItem } from '../../../api/contract.ts';
import { HeaderBar, Panel, Button, Field, TextInput, ErrorBox, Chip, Modal, Meter, EmptyState, cn } from '../components/ui';
import { GithubMark } from '../components/GithubMark';
import { api, messageFor, sha256OfFile, uploadWithProgress, type ApiResult } from '../lib/api';
import { bytes, dateTime, duration, STATE_LABEL } from '../lib/format';
import { nav } from '../lib/nav';

const TERMINAL = new Set(['completed', 'failed', 'rejected']);
const FLOW: Record<'github' | 'zip', string[]> = {
  github: ['queued', 'fetching', 'validating', 'extracting', 'scanning', 'reporting', 'completed'],
  zip: ['queued', 'validating', 'extracting', 'scanning', 'reporting', 'completed'],
};
const OUTCOME: Record<string, string> = { created: 'Projeto criado', new_version: 'Nova versão registrada no projeto existente', unchanged: 'Conteúdo idêntico a uma versão já existente — nada foi duplicado' };

type Pending = { kind: 'github' | 'zip'; candidates: DuplicateCandidate[]; submit: (opt: { mode: 'new' | 'version'; projectSlug?: string; allowDuplicate?: boolean }) => void };

export function ImportPage({ onImported }: { onImported: () => void }) {
  const [ghUrl, setGhUrl] = useState('');
  const [ghName, setGhName] = useState('');
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [zipName, setZipName] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [ghBusy, setGhBusy] = useState<string | null>(null);
  const [zipBusy, setZipBusy] = useState<string | null>(null);
  const [ghErr, setGhErr] = useState<string | null>(null);
  const [zipErr, setZipErr] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ sent: number; total: number; abort: () => void } | null>(null);
  const [tracked, setTracked] = useState<number[]>([]);
  const [history, setHistory] = useState<ImportItem[] | null>(null);
  const [historyErr, setHistoryErr] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const loadHistory = useCallback(async () => {
    const r = await api.get<{ imports: ImportItem[] }>('/api/imports?limit=15');
    if (r.ok) {
      setHistory(r.data.imports); setHistoryErr(null);
      // Retoma o acompanhamento de importações ainda em andamento (ex.: após trocar de página).
      const running = r.data.imports.filter((i) => !TERMINAL.has(i.state)).map((i) => i.id);
      if (running.length) setTracked((t) => [...new Set([...running, ...t])]);
    } else setHistoryErr(r.message);
  }, []);
  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const track = (id: number) => setTracked((t) => [id, ...t.filter((x) => x !== id)].slice(0, 4));
  const onFinished = useCallback((it: ImportItem) => {
    void loadHistory(); onImported();
    if (it.state === 'completed') {
      if (it.kind === 'github') { setGhUrl(''); setGhName(''); } else { setZipFile(null); setZipName(''); }
    }
  }, [loadHistory, onImported]);

  const accepted = (r: ApiResult<ImportAccepted>, setErr: (s: string | null) => void, kind: 'github' | 'zip', retry: Pending['submit']): void => {
    if (r.ok) { track(r.data.importId); return; }
    if (r.code === 'IMPORT_IN_PROGRESS' && typeof r.body?.importId === 'number') { track(r.body.importId as number); setErr('Esta origem já estava sendo importada — acompanhando a importação existente.'); return; }
    if (r.code === 'DUPLICATE' && Array.isArray(r.body?.candidates)) { setPending({ kind, candidates: r.body!.candidates as DuplicateCandidate[], submit: retry }); return; }
    setErr(r.message);
  };

  // ---- GitHub ----
  const sendGithub: Pending['submit'] = async (opt) => {
    setGhBusy('Enviando pedido…'); setGhErr(null);
    const r = await api.post<ImportAccepted>('/api/imports/github', { url: ghUrl.trim(), name: ghName.trim() || undefined, ...opt });
    setGhBusy(null);
    accepted(r, setGhErr, 'github', sendGithub);
  };
  const submitGithub = async () => {
    if (ghBusy) return;
    setGhBusy('Verificando duplicidade…'); setGhErr(null);
    const d = await api.get<{ candidates: DuplicateCandidate[] }>(`/api/imports/duplicates?url=${encodeURIComponent(ghUrl.trim())}`);
    setGhBusy(null);
    if (!d.ok) { setGhErr(d.message); return; }
    if (d.data.candidates.length) { setPending({ kind: 'github', candidates: d.data.candidates, submit: sendGithub }); return; }
    await sendGithub({ mode: 'new' });
  };

  // ---- ZIP ----
  const pick = (f: File | null | undefined) => {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.zip')) { setZipErr('Selecione um arquivo .zip.'); return; }
    setZipErr(null); setZipFile(f); setZipName((z) => z || f.name.replace(/\.zip$/i, ''));
  };
  const sendZip: Pending['submit'] = async (opt) => {
    if (!zipFile) return;
    setZipBusy('Enviando arquivo…'); setZipErr(null);
    const fields: Record<string, string> = { name: zipName.trim(), mode: opt.mode, allowDuplicate: String(!!opt.allowDuplicate) };
    if (opt.projectSlug) fields.projectSlug = opt.projectSlug;
    const up = uploadWithProgress<ImportAccepted>('/api/imports/upload', zipFile, fields, (sent, total) => setUpload((u) => ({ sent, total, abort: u?.abort ?? (() => {}) })));
    setUpload({ sent: 0, total: zipFile.size, abort: up.abort });
    const r = await up.promise;
    setUpload(null); setZipBusy(null);
    if (!r.ok && r.code === 'ABORTED') { setZipErr('Envio cancelado. Nada foi importado.'); return; }
    accepted(r, setZipErr, 'zip', sendZip);
  };
  const submitZip = async () => {
    if (!zipFile || zipBusy) return;
    setZipBusy('Calculando impressão digital (SHA-256) do arquivo…'); setZipErr(null);
    const sha = await sha256OfFile(zipFile).catch(() => null);
    if (sha) {
      const d = await api.get<{ candidates: DuplicateCandidate[] }>(`/api/imports/duplicates?archiveSha256=${sha}`);
      if (d.ok && d.data.candidates.length) { setZipBusy(null); setPending({ kind: 'zip', candidates: d.data.candidates, submit: sendZip }); return; }
    }
    // Sem crypto.subtle (HTTP fora de localhost), o servidor faz a mesma verificação após o envio.
    await sendZip({ mode: 'new' });
  };

  return (
    <div>
      <HeaderBar title="Importar" subtitle="Importe um repositório público do GitHub ou um arquivo ZIP. A análise é estática e local: nenhum código importado é executado." />

      <div className="grid xl:grid-cols-2 gap-6">
        <Panel>
          <div className="flex items-center gap-2 mb-4">
            <GithubMark size={16} className="text-[color:var(--color-accent-2)]" />
            <h2 className="text-[14px] font-semibold tracking-tight">Repositório do GitHub</h2>
            <Chip tone="info">público</Chip>
          </div>
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submitGithub(); }}>
            <Field label="URL do repositório" hint="github.com/{dono}/{repositório} ou …/tree/{branch}. Sem tokens; repositórios privados não são aceitos nesta versão.">
              <TextInput value={ghUrl} onChange={setGhUrl} placeholder="https://github.com/dono/repositorio" disabled={!!ghBusy} />
            </Field>
            <Field label="Nome do projeto (opcional)" hint="Se vazio, usa o nome do repositório.">
              <TextInput value={ghName} onChange={setGhName} placeholder="Ex.: Sistema de vendas" disabled={!!ghBusy} />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-[11.5px] text-[color:var(--color-text-subtle)]"><ShieldCheck size={12} className="text-[color:var(--color-ok)]" /> Anti-SSRF, DNS rebinding e redirecionamentos controlados.</span>
              <Button type="submit" variant="primary" loading={!!ghBusy} disabled={!ghUrl.trim()}>Importar e diagnosticar</Button>
            </div>
            {ghBusy && <BusyLine text={ghBusy} />}
            {ghErr && <ErrorBox>{ghErr}</ErrorBox>}
          </form>
        </Panel>

        <Panel>
          <div className="flex items-center gap-2 mb-4">
            <Upload size={16} className="text-[color:var(--color-cat-1)]" />
            <h2 className="text-[14px] font-semibold tracking-tight">Arquivo ZIP</h2>
            <Chip tone="info">.zip até 100 MB</Chip>
          </div>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={(e) => { e.preventDefault(); setDragOver(false); }}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); if (!zipBusy) pick(e.dataTransfer.files?.[0]); }}
            onClick={() => !zipBusy && fileInput.current?.click()} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !zipBusy) fileInput.current?.click(); }}
            role="button" tabIndex={0} aria-label="Selecionar arquivo ZIP"
            className={cn('rounded-lg border-2 border-dashed p-6 flex flex-col items-center justify-center gap-2 text-center cursor-pointer transition-colors',
              dragOver ? 'border-[color:var(--color-brand)] bg-[color:var(--color-brand-soft)]' : 'border-[color:var(--color-line)] bg-[color:var(--color-bg)] hover:border-[color-mix(in_oklab,var(--color-brand)_50%,var(--color-line))]')}>
            <FileArchive size={26} className="text-[color:var(--color-text-muted)]" />
            {zipFile
              ? <><p className="text-[13px] font-semibold x-break">{zipFile.name}</p><p className="text-[11.5px] text-[color:var(--color-text-muted)]">{bytes(zipFile.size)}{zipFile.size === 0 ? ' · arquivo vazio' : ''}</p></>
              : <><p className="text-[13px]">Arraste um ZIP aqui ou <span className="text-[color:var(--color-brand)] font-semibold">clique para selecionar</span></p><p className="text-[11.5px] text-[color:var(--color-text-muted)]">Todas as entradas são validadas antes de qualquer gravação.</p></>}
            <input ref={fileInput} type="file" accept=".zip,application/zip" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          <form className="flex flex-col gap-4 mt-4" onSubmit={(e) => { e.preventDefault(); void submitZip(); }}>
            <Field label="Nome do projeto (opcional)"><TextInput value={zipName} onChange={setZipName} placeholder="Ex.: Sistema de vendas" disabled={!!zipBusy} /></Field>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-[11.5px] text-[color:var(--color-text-subtle)]"><Lock size={12} className="text-[color:var(--color-ok)]" /> Nenhum código do ZIP é executado.</span>
              <Button type="submit" variant="primary" loading={!!zipBusy} disabled={!zipFile}>Importar e diagnosticar</Button>
            </div>
            {upload && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11.5px] text-[color:var(--color-text-muted)]"><span>Enviando: {bytes(upload.sent)} de {bytes(upload.total)}</span><button type="button" className="hover:text-[color:var(--color-text)] underline" onClick={upload.abort}>cancelar envio</button></div>
                <Meter label="Bytes enviados" parts={[{ value: upload.sent, color: 'var(--color-brand)' }, { value: Math.max(0, upload.total - upload.sent), color: 'transparent' }]} />
              </div>
            )}
            {zipBusy && !upload && <BusyLine text={zipBusy} />}
            {zipErr && <ErrorBox>{zipErr}</ErrorBox>}
          </form>
        </Panel>
      </div>

      {tracked.length > 0 && (
        <div className="mt-6 space-y-4">
          {tracked.map((id) => <ImportTracker key={id} id={id} onFinished={onFinished} onDismiss={() => setTracked((t) => t.filter((x) => x !== id))} />)}
        </div>
      )}

      <Panel className="mt-6" padding="none">
        <div className="flex items-center justify-between p-4 border-b border-[color:var(--color-line)]">
          <h2 className="text-[14px] font-semibold flex items-center gap-2"><History size={14} className="text-[color:var(--color-cat-5)]" /> Histórico de importações</h2>
          <Button variant="ghost" icon={RefreshCw} onClick={() => void loadHistory()}>Atualizar</Button>
        </div>
        {historyErr && <div className="p-4"><ErrorBox>{historyErr}</ErrorBox></div>}
        {history && history.length === 0 && <div className="p-4"><EmptyState icon={History} title="Nenhuma importação ainda" description="As importações aparecerão aqui com estado, duração e acesso direto ao projeto." /></div>}
        {history && history.length > 0 && (
          <div className="x-table-wrap">
            <table className="x-table">
              <thead><tr><th>#</th><th>Origem</th><th>Projeto</th><th>Estado</th><th>Resultado</th><th>Início</th><th>Duração</th></tr></thead>
              <tbody>
                {history.map((i) => (
                  <tr key={i.id}>
                    <td className="x-mono text-[11.5px]">{i.id}</td>
                    <td className="max-w-[280px]"><div className="flex items-center gap-1.5"><Chip tone={i.kind === 'github' ? 'info' : 'muted'}>{i.kind}</Chip><span className="x-mono text-[11.5px] text-[color:var(--color-text-muted)] truncate" title={i.ref ?? ''}>{i.ref ?? '—'}</span></div></td>
                    <td>{i.projectSlug ? <button type="button" className="font-medium hover:text-[color:var(--color-brand)] text-left" onClick={() => nav.project(i.projectSlug!)}>{i.projectName}</button> : <span className="text-[color:var(--color-text-subtle)]">{i.name ?? '—'}</span>}</td>
                    <td><StateChip state={i.state} /></td>
                    <td className="text-[12px] text-[color:var(--color-text-muted)] max-w-[260px]">{i.state === 'completed' ? (OUTCOME[i.outcome ?? ''] ?? '—') : i.failureCode ? messageFor(i.failureCode, i.failureMessage ?? undefined) : '—'}</td>
                    <td className="x-mono text-[11.5px] whitespace-nowrap">{dateTime(i.startedAt)}</td>
                    <td className="x-mono text-[11.5px]">{duration(i.durationMs ?? (TERMINAL.has(i.state) ? null : i.elapsedMs))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!history && !historyErr && <div className="p-4 text-[12px] text-[color:var(--color-text-muted)]">Carregando…</div>}
      </Panel>

      {pending && (
        <Modal title="Este conteúdo já foi importado" onClose={() => setPending(null)} actions={<Button icon={Ban} onClick={() => setPending(null)}>Cancelar</Button>}>
          <p className="mb-3">Encontramos {pending.candidates.length} projeto(s) com a mesma origem ou o mesmo arquivo. Escolha o que fazer — nenhuma versão anterior é apagada.</p>
          <ul className="space-y-2 mb-4">
            {pending.candidates.map((c) => (
              <li key={c.projectId} className="x-panel p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-[color:var(--color-text)] x-break">{c.name} <span className="x-mono text-[11px] text-[color:var(--color-text-subtle)]">({c.slug})</span></div>
                  <div className="text-[11.5px]">{c.reason === 'same_source' ? 'mesma origem' : c.reason === 'same_archive' ? 'mesmo arquivo' : 'mesmo conteúdo'} · {c.versions} versão(ões) · desde {dateTime(c.createdAt)}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button icon={FolderOpen} variant="ghost" onClick={() => { setPending(null); nav.project(c.slug); }}>Abrir projeto existente</Button>
                  <Button icon={GitBranch} variant="primary" onClick={() => { const p = pending; setPending(null); p.submit({ mode: 'version', projectSlug: c.slug }); }}>Importar como nova versão</Button>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--color-line)] pt-3">
            <span className="text-[12px]">Ou mantenha separado, com histórico próprio:</span>
            <Button icon={Copy} onClick={() => { const p = pending; setPending(null); p.submit({ mode: 'new', allowDuplicate: true }); }}>Criar projeto independente</Button>
          </div>
          <p className="text-[11.5px] mt-3 text-[color:var(--color-text-subtle)]">“Nova versão” atualiza o projeto existente e preserva as anteriores para rollback. Conteúdo idêntico não é duplicado.</p>
        </Modal>
      )}
    </div>
  );
}

function BusyLine({ text }: { text: string }) {
  return <div className="flex items-center gap-2 text-[12px] text-[color:var(--color-text-muted)]"><Loader2 size={14} className="animate-spin" /><span>{text}</span></div>;
}

export function StateChip({ state }: { state: string }) {
  const tone = state === 'completed' ? 'ok' : state === 'failed' || state === 'rejected' ? 'bad' : 'info';
  return <Chip tone={tone}>{STATE_LABEL[state] ?? state}</Chip>;
}

/** Acompanha UMA importação por polling (1 s; recua até 5 s se a conexão falhar). Para ao chegar a estado final. */
function ImportTracker({ id, onFinished, onDismiss }: { id: number; onFinished: (i: ImportItem) => void; onDismiss: () => void }) {
  const [it, setIt] = useState<ImportItem | null>(null);
  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [lost, setLost] = useState(false);
  const [, tick] = useState(0);
  const done = useRef(false);

  useEffect(() => {
    let stop = false; let delay = 1000; let timer = 0;
    const poll = async () => {
      const r = await api.get<ImportItem>(`/api/imports/${id}`);
      if (stop) return;
      if (r.ok) {
        setIt(r.data); setFetchedAt(Date.now()); setLost(false); delay = 1000;
        if (TERMINAL.has(r.data.state)) { if (!done.current) { done.current = true; onFinished(r.data); } return; }
      } else { setLost(true); delay = Math.min(5000, delay * 2); }
      timer = window.setTimeout(poll, delay);
    };
    void poll();
    const t = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => { stop = true; window.clearTimeout(timer); window.clearInterval(t); };
  }, [id, onFinished]);

  if (!it) return <Panel padding="md"><BusyLine text={`Consultando importação #${id}…`} /></Panel>;
  const flow = FLOW[it.kind];
  const reached = new Map(it.steps.map((s) => [s.state, s.at]));
  const finalState = TERMINAL.has(it.state);
  const failed = it.state === 'failed' || it.state === 'rejected';
  const failedAt = failed ? it.steps.filter((s) => !['failed', 'rejected'].includes(s.state)).at(-1)?.state : undefined;
  const elapsed = finalState ? (it.durationMs ?? it.elapsedMs) : it.elapsedMs + (Date.now() - fetchedAt);

  return (
    <Panel padding="md" className={cn(failed && 'border-[color-mix(in_oklab,var(--color-bad)_40%,var(--color-line))]', it.state === 'completed' && 'border-[color-mix(in_oklab,var(--color-ok)_40%,var(--color-line))]')}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[14px] font-semibold">Importação #{it.id} · {it.name ?? it.ref}</h3>
            <StateChip state={it.state} />
            {it.mode === 'version' && <Chip tone="brand">nova versão</Chip>}
          </div>
          <p className="text-[11.5px] text-[color:var(--color-text-muted)] mt-1 x-break">{it.kind === 'github' ? 'GitHub' : 'ZIP'} · {it.ref} · tempo decorrido: <span className="tabular-nums">{duration(elapsed)}</span>{lost ? ' · conexão instável, tentando novamente…' : ''}</p>
        </div>
        {finalState && <button type="button" className="text-[12px] text-[color:var(--color-text-subtle)] hover:text-[color:var(--color-text)]" onClick={onDismiss}>dispensar</button>}
      </div>

      <ol className="flex flex-wrap gap-x-5 gap-y-2 mb-1" aria-label="Etapas da importação">
        {flow.map((s) => {
          const at = reached.get(s);
          const isCurrent = !finalState && it.state === s;
          const isFailedHere = failed && failedAt === s;
          const icon = isFailedHere ? <XCircle size={16} className="text-[color:var(--color-bad)]" />
            : isCurrent ? <Loader2 size={16} className="animate-spin text-[color:var(--color-info)]" />
            : at ? <CheckCircle2 size={16} className="text-[color:var(--color-ok)]" />
            : <Circle size={16} className="text-[color:var(--color-line)]" />;
          return (
            <li key={s} className="flex items-center gap-1.5 text-[12px]">
              {icon}
              <span className={cn(at || isCurrent ? 'text-[color:var(--color-text)]' : 'text-[color:var(--color-text-subtle)]')}>{STATE_LABEL[s]}</span>
              {at && <span className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)]">{new Date(at).toLocaleTimeString('pt-BR')}</span>}
            </li>
          );
        })}
      </ol>

      {it.state === 'completed' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 rounded-md bg-[color-mix(in_oklab,var(--color-ok)_8%,var(--color-surface))]">
          <div className="text-[12.5px]"><span className="font-semibold text-[color:var(--color-ok)]">{OUTCOME[it.outcome ?? ''] ?? 'Concluída'}.</span> {it.fileCount ?? 0} arquivo(s), {bytes(it.bytes)} em {duration(it.durationMs)}.</div>
          {it.projectSlug && (
            <div className="flex gap-2">
              <Button variant="primary" icon={FolderOpen} onClick={() => nav.project(it.projectSlug!)}>Abrir projeto</Button>
              <a href={`/api/projects/${encodeURIComponent(it.projectSlug)}/report.md?view=1`} target="_blank" rel="noreferrer"><Button icon={FileText}>Relatório</Button></a>
            </div>
          )}
        </div>
      )}
      {failed && <div className="mt-4"><ErrorBox>{messageFor(it.failureCode ?? 'INTERNAL', it.failureMessage ?? undefined)}{it.failureCode ? <span className="x-mono opacity-70"> ({it.failureCode})</span> : null}</ErrorBox></div>}
    </Panel>
  );
}
