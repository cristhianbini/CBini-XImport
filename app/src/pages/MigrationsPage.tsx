import { useEffect, useState } from 'react';
import { Route, Database, ExternalLink, Lock, Upload } from 'lucide-react';
import type { PlanStep, ProjectDetail } from '../../../api/contract.ts';
import { HeaderBar, Panel, Chip, EmptyState, LoadingDots, Button, ErrorBox } from '../components/ui';
import { api } from '../lib/api';
import { nav } from '../lib/nav';
import { useProjects } from './ProjectsPage';

export function MigrationsPage() {
  const { items, error } = useProjects();
  const [plans, setPlans] = useState<Record<string, PlanStep[] | string>>({});

  useEffect(() => {
    if (!items) return;
    let stop = false;
    void (async () => {
      for (const p of items) { // sequencial de propósito: evita rajadas de requisições
        const r = await api.get<ProjectDetail>(`/api/projects/${encodeURIComponent(p.slug)}`);
        if (stop) return;
        setPlans((m) => ({ ...m, [p.slug]: r.ok ? (r.data.current?.plan ?? []) : r.message }));
      }
    })();
    return () => { stop = true; };
  }, [items]);

  return (
    <div>
      <HeaderBar title="Migrações" subtitle="Plano de migração da versão vigente de cada projeto. É um documento: nada executa automaticamente." />
      {error && <div className="mb-4"><ErrorBox>{error}</ErrorBox></div>}
      {!items && <Panel><LoadingDots label="Carregando" /></Panel>}
      {items && items.length === 0 && !error && (
        <EmptyState icon={Route} title="Nenhum plano ainda" description="Importe um projeto para gerar o plano de migração.">
          <Button variant="primary" icon={Upload} onClick={() => nav.to('import')}>Importar</Button>
        </EmptyState>
      )}
      <div className="grid 2xl:grid-cols-2 gap-6">
        {items?.map((p) => {
          const plan = plans[p.slug];
          const steps = Array.isArray(plan) ? plan : [];
          const phases = new Set(steps.map((s) => s.phase)).size;
          const approvals = steps.filter((s) => s.requiresApproval).length;
          return (
            <Panel key={p.id}>
              <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <h3 className="text-[14px] font-semibold flex items-center gap-2"><Database size={14} className="text-[color:var(--color-cat-4)]" /> {p.name}</h3>
                  <p className="text-[11.5px] text-[color:var(--color-text-muted)] mt-0.5">{plan === undefined ? 'carregando…' : typeof plan === 'string' ? plan : `${steps.length} passos · ${phases} fases · ${approvals} exigem aprovação`}</p>
                </div>
                <Button variant="ghost" icon={ExternalLink} onClick={() => nav.project(p.slug, 'plan')}>abrir plano</Button>
              </div>
              {steps.length > 0 && (
                <ul className="space-y-1 text-[12.5px]">
                  {steps.slice(0, 8).map((s) => (
                    <li key={s.id} className="flex items-start gap-2">
                      <span className="x-mono text-[10.5px] text-[color:var(--color-text-subtle)] mt-0.5 w-7">{s.id}</span>
                      <span className="flex-1">{s.title}</span>
                      {s.requiresApproval && <Chip tone="brand"><Lock size={9} /> aprovação</Chip>}
                    </li>
                  ))}
                  {steps.length > 8 && <li className="text-[11.5px] text-[color:var(--color-text-subtle)] pl-9">+ {steps.length - 8} passo(s)</li>}
                </ul>
              )}
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
