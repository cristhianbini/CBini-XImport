import { useCallback, useEffect, useState } from 'react';
import { HeartHandshake, Copy, ShieldCheck, FileText, Globe, Mail } from 'lucide-react';
import { GithubMark } from '../components/GithubMark';
import type { FreeValueStatus, HealthData, WallResponse } from '../../../api/contract.ts';
import { HeaderBar, Panel, Chip, Button, ErrorBox, Tabs, LoadingDots } from '../components/ui';
import { api } from '../lib/api';
import { FV, LANGS, type Lang } from '../i18n/freevalue';

type Tab = 'about' | 'manifesto' | 'terms' | 'mine' | 'wall' | 'contribute' | 'docs';
const money = (cents: number, lang: Lang) => (cents / 100).toLocaleString(lang === 'pt' ? 'pt-BR' : lang === 'es' ? 'es' : 'en', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });

export function FreeValuePage({ health }: { health: HealthData | null }) {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('ximport.lang') as Lang) || 'pt');
  const [tab, setTab] = useState<Tab>('about');
  const [st, setSt] = useState<FreeValueStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const t = FV[lang];
  const load = useCallback(async () => { const r = await api.get<FreeValueStatus>('/api/freevalue/status'); if (r.ok) setSt(r.data); else setErr(r.message); }, []);
  useEffect(() => { void load(); }, [load]);
  const changeLang = (l: Lang) => { setLang(l); localStorage.setItem('ximport.lang', l); };

  return (
    <div lang={lang === 'pt' ? 'pt-BR' : lang}>
      <HeaderBar title={t.title} subtitle={t.subtitle}>
        <select className="x-input h-9" value={lang} onChange={(e) => changeLang(e.target.value as Lang)} aria-label="Idioma">{LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select>
      </HeaderBar>
      <div className="x-card p-5 mb-6 flex items-center gap-4" style={{ background: 'linear-gradient(120deg, color-mix(in oklab, var(--color-brand) 16%, var(--color-surface)) 0%, var(--color-surface-2) 70%)' }}>
        <HeartHandshake size={34} className="text-[color:var(--color-brand)] shrink-0" />
        <div><div className="text-[16px] font-semibold">{t.slogan}</div><div className="text-[12px] text-[color:var(--color-text-muted)] mt-0.5">Apache License 2.0 · FreeValue · Cristhian Bini</div></div>
      </div>
      {err && <ErrorBox>{err}</ErrorBox>}
      <Tabs<Tab> value={tab} onChange={setTab} tabs={(Object.keys(t.tabs) as Tab[]).map((id) => ({ id, label: t.tabs[id] }))} />
      {tab === 'about' && <About t={t} version={st?.version ?? health?.version ?? '…'} />}
      {tab === 'manifesto' && <Panel><Chip tone="warn">{t.manifesto.draft}</Chip><div className="mt-4 space-y-3 text-[14px] leading-relaxed max-w-[780px]">{t.manifesto.paras.map((p) => <p key={p}>{p}</p>)}</div><p className="mt-5 text-[15px] font-semibold text-[color:var(--color-brand)]">{t.slogan}</p></Panel>}
      {tab === 'terms' && <Terms t={t} />}
      {tab === 'mine' && (st ? <Mine t={t} st={st} /> : <Panel><LoadingDots /></Panel>)}
      {tab === 'wall' && <Wall t={t} lang={lang} />}
      {tab === 'contribute' && <Contribute t={t} />}
      {tab === 'docs' && <Docs t={t} />}
    </div>
  );
}

type T = (typeof FV)['pt'];

function About({ t, version }: { t: T; version: string }) {
  return (
    <div className="grid xl:grid-cols-3 gap-6">
      <Panel className="xl:col-span-2"><h2 className="text-[16px] font-semibold">{t.about.product}</h2><p className="text-[13px] text-[color:var(--color-brand)] font-semibold mt-1">{t.about.productSlogan}</p><p className="text-[13.5px] text-[color:var(--color-text-muted)] leading-relaxed mt-4 max-w-[760px]">{t.about.text}</p></Panel>
      <Panel>
        <dl className="space-y-3 text-[13px]">
          <div><dt className="text-[11px] uppercase tracking-wider text-[color:var(--color-text-subtle)]">{t.about.version}</dt><dd className="font-semibold">v{version}</dd></div>
          <div><dt className="text-[11px] uppercase tracking-wider text-[color:var(--color-text-subtle)]">{t.about.creator}</dt><dd className="font-semibold">Cristhian Bini</dd></div>
          <div><dt className="text-[11px] uppercase tracking-wider text-[color:var(--color-text-subtle)]">{t.about.company}</dt><dd>CBini Soluções em TI</dd></div>
          <div><dt className="text-[11px] uppercase tracking-wider text-[color:var(--color-text-subtle)]">{t.about.site}</dt><dd><a className="inline-flex items-center gap-1 text-[color:var(--color-accent)] hover:underline" href="https://www.cbini.com.br" target="_blank" rel="noreferrer noopener"><Globe size={12} /> www.cbini.com.br</a></dd></div>
          <div><dt className="text-[11px] uppercase tracking-wider text-[color:var(--color-text-subtle)]">{t.about.email}</dt><dd><a className="inline-flex items-center gap-1 text-[color:var(--color-accent)] hover:underline" href="mailto:contato@cbini.com.br"><Mail size={12} /> contato@cbini.com.br</a></dd></div>
        </dl>
      </Panel>
    </div>
  );
}

function Terms({ t }: { t: T }) {
  return (
    <Panel>
      <Chip tone="ok">{t.terms.draftBadge}</Chip>
      <p className="mt-4 text-[13px] leading-relaxed max-w-[820px]">{t.terms.notOss}</p>
      <ul className="mt-4 space-y-2 text-[13px]">{t.terms.principles.map((p) => <li key={p} className="flex gap-2"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-[color:var(--color-ok)]" />{p}</li>)}</ul>
      <p className="mt-4 text-[12.5px] text-[color:var(--color-text-muted)]">{t.terms.pending}</p>
    </Panel>
  );
}

function Mine({ t, st }: { t: T; st: FreeValueStatus }) {
  const [copied, setCopied] = useState(false);
  return (
    <Panel>
      <p className="text-[13.5px] font-semibold text-[color:var(--color-ok)] mb-4">{t.mine.freeUse}</p>
      <div className="text-[11px] uppercase tracking-wider text-[color:var(--color-text-subtle)]">{t.mine.installation}</div>
      <div className="flex flex-wrap items-center gap-2 mt-1"><code className="x-mono text-[13px] x-break">{st.installationId}</code>
        <Button variant="ghost" icon={Copy} onClick={() => void navigator.clipboard?.writeText(st.installationId).then(() => setCopied(true))}>{copied ? t.mine.copied : t.mine.copy}</Button></div>
      <p className="text-[11.5px] text-[color:var(--color-text-subtle)] mt-1">{t.mine.privacy}</p>
    </Panel>
  );
}

function Wall({ t, lang }: { t: T; lang: Lang }) {
  const [view, setView] = useState<'top' | 'recent' | 'monthly' | 'accumulated' | 'product'>('top');
  const [demo, setDemo] = useState(false);
  const [w, setW] = useState<WallResponse | null>(null);
  useEffect(() => { setW(null); void api.get<WallResponse>(`/api/freevalue/wall?view=${view}${demo ? '&demo=1' : ''}${view === 'monthly' && demo ? '&month=2026-11' : ''}${view === 'product' ? '&product=cbini-ximport' : ''}`).then((r) => { if (r.ok) setW(r.data); }); }, [view, demo]);
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(lang === 'pt' ? 'pt-BR' : lang) : '—');
  return (
    <Panel padding="none">
      <div className="p-3 border-b border-[color:var(--color-line)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">{(Object.keys(t.wall.views) as (keyof T['wall']['views'])[]).map((v) => <button key={v} type="button" onClick={() => setView(v)} className={`x-chip ${view === v ? 'x-chip-brand' : ''}`}>{t.wall.views[v]}</button>)}</div>
        <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} /> {t.wall.demo}</label>
      </div>
      {demo && <div className="px-4 py-2 text-[12px] font-semibold text-[color:var(--color-warn)] bg-[color-mix(in_oklab,var(--color-warn)_10%,transparent)]">{t.wall.demoBanner}</div>}
      {!w ? <div className="p-4"><LoadingDots /></div> : w.entries.length === 0 ? (
        <div className="p-10 text-center"><HeartHandshake size={30} className="mx-auto text-[color:var(--color-text-subtle)]" /><p className="mt-3 text-[14px] font-semibold">{t.wall.empty}</p><p className="text-[12px] text-[color:var(--color-text-muted)] mt-1 max-w-md mx-auto">{t.wall.emptyHint}</p></div>
      ) : (
        <div className="x-table-wrap"><table className="x-table" style={{ tableLayout: 'fixed' }}>
          <colgroup><col style={{ width: '9.5rem' }} /><col /><col style={{ width: '8.5rem' }} /></colgroup>
          <thead><tr><th className="text-right">{t.wall.cols.value}</th><th>{t.wall.cols.supporter}</th><th>{t.wall.cols.date}</th></tr></thead>
          <tbody>{w.entries.map((e) => (
            <tr key={e.supporterKey}>
              <td className="text-right tabular-nums font-semibold whitespace-nowrap">{e.amountCents === null ? <span className="text-[color:var(--color-text-subtle)] font-normal">{t.wall.hidden}</span> : money(e.amountCents, lang)}</td>
              <td className="min-w-0"><div className={`truncate ${e.anonymous ? 'italic text-[color:var(--color-text-muted)]' : 'font-medium'}`}>{e.anonymous ? t.wall.anonymous : e.name}</div>{e.contributions > 1 && <div className="text-[11px] text-[color:var(--color-text-subtle)]">{e.contributions} {t.wall.times}</div>}</td>
              <td className="tabular-nums whitespace-nowrap text-[12.5px]">{date(e.date)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <div className="p-3 border-t border-[color:var(--color-line)] flex flex-wrap justify-between gap-2 text-[11.5px] text-[color:var(--color-text-subtle)]"><span>{t.wall.thanks}</span><span>{t.wall.lastSync}: {w?.syncedAt ? date(w.syncedAt) : t.wall.never}</span></div>
    </Panel>
  );
}

function Contribute({ t }: { t: T }) {
  return (
    <Panel>
      <h3 className="text-[15px] font-semibold">{t.contribute.title}</h3>
      <p className="text-[13px] text-[color:var(--color-text-muted)] mt-1 max-w-[780px]">{t.contribute.text}</p>
      <p className="text-[12px] text-[color:var(--color-warn)] mt-3">{t.contribute.unavailable}</p>
      <p className="text-[12px] text-[color:var(--color-text-subtle)] mt-2">{t.contribute.again}</p>
    </Panel>
  );
}

function Docs({ t }: { t: T }) {
  return (
    <div className="grid xl:grid-cols-2 gap-6">
      <Panel>
        <h3 className="text-[14px] font-semibold flex items-center gap-2"><GithubMark size={14} /> {t.docs.repo}</h3>
        <p className="text-[12.5px] text-[color:var(--color-text-muted)] mt-1">{t.docs.repoState}</p>
        <h3 className="text-[14px] font-semibold mt-5 flex items-center gap-2"><FileText size={14} /> {t.docs.docsLocal}</h3>
        <ul className="x-mono text-[12px] mt-2 space-y-1 text-[color:var(--color-text-muted)]">{['README.md', 'LICENSE', 'NOTICE', 'MANIFESTO.md', 'SECURITY.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'docs/install.md', 'docs/architecture.md', 'docs/freevalue.md', 'docs/roadmap.md'].map((d) => <li key={d}>{d}</li>)}</ul>
      </Panel>
      <Panel>
        <h3 className="text-[14px] font-semibold">{t.docs.roadmap}</h3>
        <ul className="text-[12.5px] mt-2 space-y-1.5">{t.docs.roadmapItems.map((r) => <li key={r}>• {r}</li>)}</ul>
      </Panel>
    </div>
  );
}
