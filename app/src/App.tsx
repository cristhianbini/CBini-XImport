import { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import type { HealthData } from '../../api/contract.ts';
import { Sidebar, Logo, type NavKey } from './components/Sidebar';
import { ImportPage } from './pages/ImportPage';
import { OverviewPage } from './pages/OverviewPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { MigrationsPage } from './pages/MigrationsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { EngineeringPage } from './pages/EngineeringPage';
import { FreeValuePage } from './pages/FreeValuePage';
import { api } from './lib/api';
import { nav } from './lib/nav';

type Route = { kind: 'page'; nav: NavKey } | { kind: 'project'; slug: string; tab?: string; snapshot?: number };
const VALID: readonly NavKey[] = ['overview', 'import', 'projects', 'diagnostics', 'migrations', 'engineering', 'reports', 'settings', 'freevalue'];

function parseHash(h: string): Route {
  const raw = h.replace(/^#\/?/, '');
  if (!raw) return { kind: 'page', nav: 'overview' };
  const [base, qs] = raw.split('?');
  const params = new URLSearchParams(qs ?? '');
  const slug = params.get('slug') ?? '';
  if (base === 'projects' && slug) return { kind: 'project', slug, tab: params.get('tab') ?? undefined, snapshot: Number(params.get('v')) || undefined };
  if ((VALID as readonly string[]).includes(base)) return { kind: 'page', nav: base as NavKey };
  return { kind: 'page', nav: 'overview' };
}

export function App() {
  const [route, setRoute] = useState<Route>(parseHash(window.location.hash));
  const [health, setHealth] = useState<HealthData | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const refreshHealth = useCallback(() => { void api.get<HealthData>('/api/health').then((r) => { if (r.ok) setHealth(r.data); }); }, []);

  useEffect(() => {
    const onHash = () => { setRoute(parseHash(window.location.hash)); document.getElementById('main')?.scrollTo({ top: 0 }); };
    window.addEventListener('hashchange', onHash);
    refreshHealth();
    const t = window.setInterval(refreshHealth, 60_000);
    return () => { window.removeEventListener('hashchange', onHash); window.clearInterval(t); };
  }, [refreshHealth]);

  // Nota: a 0.2.x remontava a página inteira (key) ao concluir uma importação, apagando o resultado da tela.
  // Agora cada página mantém seu estado e a atualização de indicadores é feita por refreshHealth().
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar active={route.kind === 'project' ? 'projects' : route.nav} onChange={nav.to} health={health} open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden flex items-center gap-3 px-4 h-14 border-b border-[color:var(--color-line)] bg-[color:var(--color-surface)]">
          <button type="button" className="x-btn x-btn-ghost h-9 px-2" onClick={() => setMenuOpen(true)} aria-label="Abrir menu"><Menu size={18} /></button>
          <Logo size={28} /><span className="text-[14px] font-semibold">CBini XImport</span>
        </header>
        <main id="main" className="flex-1 overflow-auto">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6 lg:py-8">
            {route.kind === 'project'
              ? <ProjectDetailPage key={route.slug} slug={route.slug} tab={route.tab} snapshot={route.snapshot} onChanged={refreshHealth} />
              : (
                <>
                  {route.nav === 'overview' && <OverviewPage />}
                  {route.nav === 'import' && <ImportPage onImported={refreshHealth} />}
                  {route.nav === 'projects' && <ProjectsPage />}
                  {route.nav === 'diagnostics' && <DiagnosticsPage />}
                  {route.nav === 'migrations' && <MigrationsPage />}
                  {route.nav === 'reports' && <ReportsPage />}
                  {route.nav === 'settings' && <SettingsPage health={health} />}
                  {route.nav === 'engineering' && <EngineeringPage />}
                  {route.nav === 'freevalue' && <FreeValuePage health={health} />}
                </>
              )}
          </div>
        </main>
      </div>
    </div>
  );
}
