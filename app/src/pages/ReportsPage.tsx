import { FileText, Download, ExternalLink, Upload } from 'lucide-react';
import { HeaderBar, Panel, Chip, EmptyState, LoadingDots, Button, ErrorBox } from '../components/ui';
import { dateTime, OVERALL_LABEL, overallTone } from '../lib/format';
import { nav } from '../lib/nav';
import { useProjects } from './ProjectsPage';

export function ReportsPage() {
  const { items, error } = useProjects();
  return (
    <div>
      <HeaderBar title="Relatórios" subtitle="Relatório de engenharia (Markdown) da versão vigente, gerado a partir dos mesmos dados exibidos no painel." />
      {error && <div className="mb-4"><ErrorBox>{error}</ErrorBox></div>}
      {!items && <Panel><LoadingDots label="Carregando" /></Panel>}
      {items && items.length === 0 && !error && (
        <EmptyState icon={FileText} title="Sem relatórios ainda" description="Cada projeto importado ganha um relatório técnico.">
          <Button variant="primary" icon={Upload} onClick={() => nav.to('import')}>Importar</Button>
        </EmptyState>
      )}
      {items && items.length > 0 && (
        <Panel padding="none">
          <div className="x-table-wrap">
            <table className="x-table">
              <thead><tr><th>Projeto</th><th>Diagnóstico</th><th>Versões</th><th>Atualizado</th><th className="w-px"></th></tr></thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td><button type="button" onClick={() => nav.project(p.slug)} className="text-left font-medium hover:text-[color:var(--color-brand)]">{p.name}</button><div className="x-mono text-[11px] text-[color:var(--color-text-subtle)]">{p.slug}</div></td>
                    <td>{p.overall ? <Chip tone={overallTone(p.overall)}>{OVERALL_LABEL[p.overall]}</Chip> : '—'}</td>
                    <td className="tabular-nums">{p.versions}</td>
                    <td className="x-mono text-[11.5px] whitespace-nowrap">{dateTime(p.updatedAt)}</td>
                    <td><div className="flex gap-2">
                      <a href={`/api/projects/${encodeURIComponent(p.slug)}/report.md?view=1`} target="_blank" rel="noreferrer"><Button variant="ghost" icon={ExternalLink}>abrir</Button></a>
                      <a href={`/api/projects/${encodeURIComponent(p.slug)}/report.md?download=1`}><Button variant="ghost" icon={Download}>baixar</Button></a>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="p-3 text-[11px] text-[color:var(--color-text-subtle)] border-t border-[color:var(--color-line)]">Exportação em PDF: indisponível nesta versão (planejada sem novas dependências).</p>
        </Panel>
      )}
    </div>
  );
}
