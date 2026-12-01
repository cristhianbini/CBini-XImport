import { useEffect, useMemo, useState } from 'react';
import { FolderGit2, RefreshCw, Plus, Copy, Search, Trash2 } from 'lucide-react';
import type { ProjectListItem } from '../../../api/contract.ts';
import { HeaderBar, Panel, EmptyState, Button, Stat, LoadingDots, Chip, ErrorBox, SeverityBar } from '../components/ui';
import { api } from '../lib/api';
import { bytes, dateTime, OVERALL_LABEL, OVERALL_HINT, overallTone } from '../lib/format';
import { nav } from '../lib/nav';

export function useProjects(archived = false) {
  const [items, setItems] = useState<ProjectListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setError(null);
    const r = await api.get<{ projects: ProjectListItem[] }>(`/api/projects${archived ? '?archived=1' : ''}`);
    if (r.ok) setItems(r.data.projects); else { setError(r.message); setItems((x) => x ?? []); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setItems(null); void load(); }, [archived]);
  return { items, error, reload: load };
}

export function ProjectsPage() {
  const [trash, setTrash] = useState(false);
  const { items, error, reload } = useProjects(trash);
  const [q, setQ] = useState('');
  const filtered = useMemo(() => (items ?? []).filter((p) => !q || `${p.name} ${p.slug} ${p.sourceRef ?? ''}`.toLowerCase().includes(q.toLowerCase())), [items, q]);
  const stats = useMemo(() => items && ({ total: items.length, github: items.filter((i) => i.sourceType === 'github').length, zip: items.filter((i) => i.sourceType === 'zip').length, dup: items.filter((i) => i.sameContentAs > 0).length }), [items]);

  return (
    <div>
      <HeaderBar title="Projetos" subtitle="Cada projeto guarda suas versões (snapshots imutáveis), diagnósticos e histórico de importações.">
        <Button variant="ghost" onClick={() => setTrash((t) => !t)} icon={trash ? FolderGit2 : Trash2}>{trash ? 'Ver ativos' : 'Lixeira'}</Button>
        <Button variant="ghost" onClick={() => void reload()} icon={RefreshCw}>Atualizar</Button>
        <Button variant="primary" onClick={() => nav.to('import')} icon={Plus}>Nova importação</Button>
      </HeaderBar>

      {error && <div className="mb-4"><ErrorBox>{error}</ErrorBox></div>}

      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <Stat label="Total" value={stats.total} icon={FolderGit2} color="var(--color-cat-2)" />
          <Stat label="Do GitHub" value={stats.github} />
          <Stat label="De ZIP" value={stats.zip} />
          <Stat label="Possíveis duplicados" value={stats.dup} sub={stats.dup ? 'conteúdo idêntico a outro projeto' : 'nenhum'} icon={Copy} color="var(--color-cat-4)" />
        </div>
      )}

      {items === null && <Panel><LoadingDots label="Carregando projetos" /></Panel>}

      {trash && items !== null && items.length === 0 && !error && <EmptyState icon={Trash2} title="Lixeira vazia" description="Projetos excluídos ficam aqui até a exclusão definitiva." />}
      {!trash && items !== null && items.length === 0 && !error && (
        <EmptyState icon={FolderGit2} title="Nenhum projeto ainda" description="Importe um repositório público do GitHub ou um arquivo ZIP. O XImport analisa a engenharia do projeto sem executar código.">
          <Button variant="primary" onClick={() => nav.to('import')} icon={Plus}>Importar o primeiro projeto</Button>
        </EmptyState>
      )}

      {items !== null && items.length > 0 && (
        <Panel padding="none">
          <div className="p-3 border-b border-[color:var(--color-line)] flex items-center gap-2">
            <Search size={14} className="text-[color:var(--color-text-subtle)]" />
            <input className="x-input h-8 flex-1 max-w-[360px]" placeholder="Filtrar por nome, slug ou origem" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrar projetos" />
          </div>
          <div className="x-table-wrap">
            <table className="x-table">
              <thead><tr><th>Projeto</th><th>Origem</th><th>Diagnóstico</th><th>Achados</th><th>Versões</th><th>Tamanho</th><th>Atualizado</th></tr></thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id} className="cursor-pointer hover:bg-[color:var(--color-surface-2)]" onClick={() => nav.project(p.slug)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') nav.project(p.slug); }}>
                    <td className="min-w-[200px]">
                      <div className="font-semibold">{p.name}</div>
                      <div className="x-mono text-[11px] text-[color:var(--color-text-subtle)]">{p.slug}</div>
                      {p.sameContentAs > 0 && <div className="mt-1"><Chip tone="warn"><Copy size={10} /> idêntico a {p.sameContentAs} outro(s)</Chip></div>}
                    </td>
                    <td className="max-w-[240px]"><Chip tone={p.sourceType === 'github' ? 'info' : 'muted'}>{p.sourceType}</Chip><div className="x-mono text-[11px] text-[color:var(--color-text-muted)] mt-1 truncate" title={p.sourceRef ?? ''}>{p.sourceRef ?? '—'}</div></td>
                    <td>{p.overall ? <Chip tone={overallTone(p.overall)} title={OVERALL_HINT[p.overall]}>{OVERALL_LABEL[p.overall]}</Chip> : <Chip>Sem diagnóstico</Chip>}{p.rulesVersion && <div className="text-[10.5px] text-[color:var(--color-text-subtle)] mt-1">regras {p.rulesVersion}</div>}</td>
                    <td className="min-w-[150px]"><SeverityBar counts={p.findings as unknown as Record<string, number>} /></td>
                    <td className="tabular-nums">{p.versions}</td>
                    <td className="tabular-nums whitespace-nowrap text-[12px]">{bytes(p.bytes)}<div className="text-[11px] text-[color:var(--color-text-subtle)]">{p.files} arq.</div></td>
                    <td className="x-mono text-[11.5px] whitespace-nowrap">{dateTime(p.updatedAt)}</td>
                  </tr>
                ))}
                {filtered.length === 0 && <tr><td colSpan={7} className="text-center text-[12px] text-[color:var(--color-text-muted)] py-6">Nenhum projeto corresponde ao filtro.</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
