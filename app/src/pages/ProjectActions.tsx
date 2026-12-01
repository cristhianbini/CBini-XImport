import { useState } from 'react';
import { Pencil, Trash2, RotateCcw, AlertTriangle } from 'lucide-react';
import type { ProjectDetail } from '../../../api/contract.ts';
import { Button, ErrorBox, Field, Modal, TextInput } from '../components/ui';
import { useAuth } from '../components/AuthGate';
import { api } from '../lib/api';
import { bytes } from '../lib/format';
import { nav } from '../lib/nav';

type P = ProjectDetail['project'];

/** Renomear e mover para a lixeira. A exclusão definitiva só existe a partir da lixeira (duas etapas). */
export function ProjectActions({ project, onChanged }: { project: P; onChanged: () => void }) {
  const [modal, setModal] = useState<'rename' | 'archive' | null>(null);
  const [name, setName] = useState(project.name);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const close = () => { setModal(null); setErr(null); setConfirm(''); };
  const run = async (fn: () => Promise<{ ok: boolean; message?: string }>, after: () => void) => {
    setBusy(true); setErr(null); const r = await fn(); setBusy(false);
    if (r.ok) { close(); after(); } else setErr(r.message ?? 'Falha.');
  };
  if (project.archivedAt) return null;
  return (
    <>
      <Button variant="ghost" icon={Pencil} onClick={() => { setName(project.name); setModal('rename'); }}>Renomear</Button>
      <Button variant="ghost" icon={Trash2} onClick={() => setModal('archive')}>Excluir</Button>
      {modal === 'rename' && (
        <Modal title="Renomear projeto" onClose={close} actions={<><Button onClick={close}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void run(() => api.patch(`/api/projects/${encodeURIComponent(project.slug)}`, { name: name.trim() }), onChanged)}>Salvar</Button></>}>
          <Field label="Nome de exibição" hint={`O identificador "${project.slug}" não muda (links, relatórios e auditoria continuam válidos).`}><TextInput value={name} onChange={setName} autoFocus /></Field>
          {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
        </Modal>
      )}
      {modal === 'archive' && (
        <Modal title="Mover projeto para a lixeira?" onClose={close} actions={<><Button onClick={close}>Cancelar</Button><Button variant="danger" loading={busy} disabled={confirm !== project.slug} onClick={() => void run(() => api.del(`/api/projects/${encodeURIComponent(project.slug)}`, { confirm }), () => nav.to('projects'))}>Mover para a lixeira</Button></>}>
          <p className="mb-3">O projeto sai das listas, mas <strong>nada é apagado</strong>: versões, análises e snapshots continuam guardados e ele pode ser restaurado. A exclusão definitiva é feita depois, na lixeira, por um administrador.</p>
          <Field label={`Digite ${project.slug} para confirmar`}><TextInput value={confirm} onChange={setConfirm} autoFocus /></Field>
          {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
        </Modal>
      )}
    </>
  );
}

export function ArchivedBanner({ project, onChanged }: { project: P; onChanged: () => void }) {
  const auth = useAuth();
  const isAdmin = !auth || auth.state.mode !== 'password' || auth.state.user?.role === 'admin';
  const [open, setOpen] = useState(false); const [confirm, setConfirm] = useState('');
  const [impact, setImpact] = useState<ProjectDetail['deletionImpact'] | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null);
  const openPurge = async () => {
    setOpen(true);
    const r = await api.get<ProjectDetail>(`/api/projects/${encodeURIComponent(project.slug)}`);
    if (r.ok) setImpact(r.data.deletionImpact);
  };
  const restore = async () => { setBusy(true); const r = await api.post(`/api/projects/${encodeURIComponent(project.slug)}/restore`); setBusy(false); if (r.ok) onChanged(); else setErr(r.message); };
  const purge = async () => {
    setBusy(true); setErr(null);
    const r = await api.post<{ versions: number; removedSnapshots: number; reclaimedBytes: number }>(`/api/projects/${encodeURIComponent(project.slug)}/purge`, { confirm });
    setBusy(false);
    if (r.ok) { setDone(`Projeto excluído: ${r.data.versions} versão(ões), ${r.data.removedSnapshots} snapshot(s) removido(s), ${bytes(r.data.reclaimedBytes)} recuperados.`); setOpen(false); window.setTimeout(() => nav.to('projects'), 1800); }
    else setErr(r.message);
  };
  return (
    <div className="mb-4 x-panel p-3 text-[12.5px] flex flex-wrap items-center justify-between gap-2 border-[color-mix(in_oklab,var(--color-warn)_40%,var(--color-line))]">
      <span className="flex items-center gap-2"><Trash2 size={14} className="text-[color:var(--color-warn)]" />{done ?? 'Este projeto está na lixeira. Ele não aparece nas listas e não recebe novas versões.'}</span>
      {!done && <div className="flex gap-2">
        <Button icon={RotateCcw} loading={busy && !open} onClick={() => void restore()}>Restaurar</Button>
        {isAdmin && <Button variant="danger" icon={AlertTriangle} onClick={() => void openPurge()}>Excluir definitivamente</Button>}
      </div>}
      {err && !open && <div className="w-full"><ErrorBox>{err}</ErrorBox></div>}
      {open && (
        <Modal title="Exclusão definitiva" onClose={() => { setOpen(false); setConfirm(''); }} actions={<><Button onClick={() => setOpen(false)}>Cancelar</Button><Button variant="danger" loading={busy} disabled={confirm !== project.slug} onClick={() => void purge()}>Excluir para sempre</Button></>}>
          <p className="mb-2">Esta ação <strong>não pode ser desfeita</strong>. Serão removidos o projeto, suas versões, análises e histórico de importações vinculado. A auditoria registra a exclusão.</p>
          {impact ? (
            <ul className="mb-3 text-[12.5px] space-y-1">
              <li>• {impact.snapshots} versão(ões) do projeto.</li>
              <li>• {impact.exclusiveHashes.length} snapshot(s) exclusivo(s) apagado(s) do disco — {bytes(impact.reclaimableBytes)} recuperados.</li>
              <li>• {impact.sharedHashes.length} snapshot(s) compartilhado(s) com outros projetos — <strong>preservado(s)</strong>.</li>
            </ul>
          ) : <p className="mb-3">Calculando impacto…</p>}
          <Field label={`Digite ${project.slug} para confirmar`}><TextInput value={confirm} onChange={setConfirm} autoFocus /></Field>
          {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
        </Modal>
      )}
    </div>
  );
}
