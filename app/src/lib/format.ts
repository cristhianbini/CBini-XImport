export function bytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MiB`;
  return `${(n / 1024 ** 3).toFixed(2)} GiB`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function duration(ms: number | null | undefined): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return 'agora';
  if (diff < 3_600_000) return `há ${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return `há ${Math.floor(diff / 3_600_000)} h`;
  return `há ${Math.floor(diff / 86_400_000)} d`;
}

export const STATE_LABEL: Record<string, string> = {
  queued: 'Na fila', fetching: 'Baixando do GitHub', validating: 'Validando', extracting: 'Extraindo com segurança',
  scanning: 'Analisando', reporting: 'Gravando diagnóstico', completed: 'Concluída', failed: 'Falhou', rejected: 'Rejeitada',
};

/** Rótulos curtos (cabem em uma linha); o significado completo vai na dica (OVERALL_HINT). Estados da API não mudam. */
export const OVERALL_LABEL: Record<string, string> = { compatible: 'Compatível', adaptation: 'Adaptar', blocking: 'Bloqueante', unknown: 'Desconhecido', not_used: 'Não usado' };
export const OVERALL_HINT: Record<string, string> = {
  compatible: 'Funciona na infraestrutura própria sem reescrita.', adaptation: 'Requer adaptação antes de migrar.',
  blocking: 'Impede a migração até uma decisão humana.', unknown: 'Faltam evidências para concluir (ex.: schema fora do repositório).', not_used: 'Recurso não utilizado pelo projeto.',
};
export const PORT_LABEL: Record<string, string> = { portable: 'Portável', adapt: 'Adaptar', replace: 'Substituir', remove: 'Remover' };
export const PORT_HINT: Record<string, string> = { portable: 'Roda igual em servidor próprio.', adapt: 'Exige configuração ou serviço adicional.', replace: 'Depende de plataforma proprietária e precisa ser substituída.', remove: 'Só serve à plataforma de origem; pode ser removida.' };
export const overallTone = (s: string | null | undefined) => (s === 'blocking' ? 'bad' : s === 'adaptation' ? 'warn' : s === 'compatible' ? 'ok' : 'info') as 'bad' | 'warn' | 'ok' | 'info';
