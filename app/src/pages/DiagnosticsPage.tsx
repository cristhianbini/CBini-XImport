import { Stethoscope, ArrowRight, Upload } from 'lucide-react';
import { HeaderBar, Panel, LoadingDots, EmptyState, Chip, Button, ErrorBox, SeverityBar } from '../components/ui';
import { OVERALL_LABEL, overallTone, bytes } from '../lib/format';
import { nav } from '../lib/nav';
import { useProjects } from './ProjectsPage';

export function DiagnosticsPage() {
  const { items, error } = useProjects();
  return (
    <div>
      <HeaderBar title="Diagnósticos" subtitle="Estado de cada projeto em relação à infraestrutura própria (Modalidade A — PostgreSQL nativo)." />
      {error && <div className="mb-4"><ErrorBox>{error}</ErrorBox></div>}
      {items === null && <Panel><LoadingDots label="Carregando diagnósticos" /></Panel>}
      {items !== null && items.length === 0 && !error && (
        <EmptyState icon={Stethoscope} title="Sem diagnósticos ainda" description="Cada importação gera automaticamente um diagnóstico por capacidade.">
          <Button variant="primary" icon={Upload} onClick={() => nav.to('import')}>Importar</Button>
        </EmptyState>
      )}
      {items !== null && items.length > 0 && (
        <Panel padding="none">
          <div className="x-table-wrap">
            <table className="x-table">
              <thead><tr><th>Projeto</th><th>Estado geral</th><th>Achados</th><th>Regras</th><th>Tamanho</th><th></th></tr></thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id} className="cursor-pointer hover:bg-[color:var(--color-surface-2)]" onClick={() => nav.project(p.slug, 'summary')}>
                    <td className="font-medium">{p.name}<div className="x-mono text-[11px] text-[color:var(--color-text-subtle)]">{p.slug}</div></td>
                    <td>{p.overall ? <Chip tone={overallTone(p.overall)}>{OVERALL_LABEL[p.overall]}</Chip> : '—'}</td>
                    <td className="min-w-[150px]"><SeverityBar counts={p.findings as unknown as Record<string, number>} /></td>
                    <td className="text-[12px]">{p.rulesVersion ?? '—'}</td>
                    <td className="x-mono text-[11.5px] whitespace-nowrap">{bytes(p.bytes)} · {p.files} arq.</td>
                    <td><ArrowRight size={14} className="opacity-50" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
