/**
 * Mural de apoiadores — agregações puras sobre contribuições CONFIRMADAS.
 * Privacidade: nome, valor e data só aparecem com autorização explícita e revogável de cada apoiador.
 * Contribuições adicionais se acumulam no mesmo apoiador. Estornadas/contestadas não contam.
 */
import crypto from 'node:crypto';
export interface Contribution {
  id: string; supporterId: string; product: string; amountCents: number; currency: 'BRL'; confirmedAt: string;
  status: 'confirmed' | 'refunded' | 'disputed';
  consent: { showName: boolean; showAmount: boolean; showDate: boolean };
  publicName: string | null;
  /** Dados de demonstração SEMPRE marcados — nunca misturados com reais. */
  synthetic?: boolean;
}
export interface WallEntry { supporterKey: string; name: string; anonymous: boolean; amountCents: number | null; date: string | null; contributions: number; products: string[]; synthetic: boolean }
export type WallView = 'top' | 'recent' | 'monthly' | 'accumulated' | 'product';

const ANON = 'Apoiador anônimo';

function aggregate(list: Contribution[]): WallEntry[] {
  const by = new Map<string, Contribution[]>();
  for (const c of list.filter((x) => x.status === 'confirmed')) (by.get(c.supporterId) ?? by.set(c.supporterId, []).get(c.supporterId)!).push(c);
  return [...by.entries()].map(([sid, cs]) => {
    const latest = [...cs].sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt))[0];
    // O consentimento vigente é o da contribuição mais recente (permite retirar a autorização depois).
    const consent = latest.consent;
    const total = cs.reduce((n, c) => n + c.amountCents, 0);
    return {
      // Chave pública sempre por hash: o identificador interno do apoiador nunca aparece no mural.
      supporterKey: crypto.createHash('sha256').update(`wall:${sid}`).digest('hex').slice(0, 16),
      name: consent.showName && latest.publicName ? latest.publicName : ANON, anonymous: !(consent.showName && latest.publicName),
      amountCents: consent.showAmount ? total : null, date: consent.showDate ? latest.confirmedAt : null,
      contributions: cs.length, products: [...new Set(cs.map((c) => c.product))].sort(), synthetic: cs.some((c) => c.synthetic),
    };
  });
}

export function buildWall(list: Contribution[], view: WallView, opts: { month?: string; product?: string; limit?: number } = {}): WallEntry[] {
  let src = list;
  if (view === 'monthly') { const m = opts.month ?? new Date().toISOString().slice(0, 7); src = list.filter((c) => c.confirmedAt.startsWith(m)); }
  if (view === 'product' && opts.product) src = list.filter((c) => c.product === opts.product);
  const entries = aggregate(src);
  // Quem ocultou o valor não é posicionado pelo valor (a posição revelaria o montante): entra após os visíveis, por data.
  const byValue = (a: WallEntry, b: WallEntry) => {
    if ((a.amountCents === null) !== (b.amountCents === null)) return a.amountCents === null ? 1 : -1;
    return (b.amountCents ?? 0) - (a.amountCents ?? 0) || (b.date ?? '').localeCompare(a.date ?? '');
  };
  const sorted = view === 'recent' ? entries.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')) : entries.sort(byValue);
  return sorted.slice(0, opts.limit ?? 100);
}

/** Dados de DEMONSTRAÇÃO, explicitamente sintéticos (nomes genéricos, marcados como synthetic). */
export function demoContributions(): Contribution[] {
  const base: [string, number, string, boolean, boolean][] = [
    ['Apoiador de demonstração A', 5000, '2026-11-02', true, true], ['Apoiador de demonstração B', 1, '2026-11-10', true, true],
    ['Apoiador de demonstração C', 25000, '2026-10-21', true, false], ['', 1500, '2026-11-15', false, true],
    ['Apoiador de demonstração A', 2000, '2026-11-20', true, true], ['Apoiador de demonstração D', 990, '2026-09-05', true, true],
  ];
  return base.map(([name, cents, d, showName, showAmount], i) => ({
    id: `demo-${i}`, supporterId: `demo-${name || 'anon'}`, product: i === 5 ? 'outro-produto-cbini' : 'cbini-ximport', amountCents: cents, currency: 'BRL',
    confirmedAt: `${d}T12:00:00.000Z`, status: 'confirmed', consent: { showName, showAmount, showDate: true }, publicName: name || null, synthetic: true,
  }));
}
