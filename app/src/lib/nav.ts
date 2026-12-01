import type { NavKey } from '../components/Sidebar';

/** Navegação por hash compartilhada pelas páginas (roteamento sem dependência extra). */
export const nav = {
  to: (n: NavKey) => { window.location.hash = n === 'overview' ? '' : n; },
  project: (slug: string, tab?: string, snapshot?: number) => {
    const q = new URLSearchParams({ slug });
    if (tab) q.set('tab', tab);
    if (snapshot) q.set('v', String(snapshot));
    window.location.hash = `projects?${q.toString()}`;
  },
};
