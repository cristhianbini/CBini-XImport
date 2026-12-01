/** Rótulos curtos (uma linha) da Central de Engenharia. Os estados da API não mudam. */
export const TASK_STATE: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'brand'; hint: string }> = {
  blocked: { label: 'Bloqueada', tone: 'muted', hint: 'Depende de recurso ainda indisponível (veja o motivo).' },
  pending: { label: 'Pendente', tone: 'info', hint: 'Aguardando execução ou conclusão.' },
  awaiting_approval: { label: 'Aguarda aprovação', tone: 'brand', hint: 'Precisa da decisão do operador.' },
  approved: { label: 'Aprovada', tone: 'ok', hint: 'Aprovada; pode ser executada/concluída.' },
  running: { label: 'Em execução', tone: 'info', hint: 'Em execução por um motor.' },
  done: { label: 'Concluída', tone: 'ok', hint: 'Concluída.' },
  failed: { label: 'Falhou', tone: 'bad', hint: 'Terminou com erro.' },
  cancelled: { label: 'Cancelada', tone: 'muted', hint: 'Cancelada.' },
  skipped: { label: 'Pulada', tone: 'muted', hint: 'Marcada como não necessária.' },
};
export const MISSION_STATE: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'brand' }> = {
  planned: { label: 'Planejada', tone: 'info' }, active: { label: 'Em andamento', tone: 'brand' }, paused: { label: 'Pausada', tone: 'warn' },
  completed: { label: 'Concluída', tone: 'ok' }, cancelled: { label: 'Cancelada', tone: 'muted' },
};
export const MODE: Record<string, { label: string; hint: string }> = {
  economico: { label: 'Econômico', hint: 'Responsabilidades agrupadas em até 3 sessões de IA.' },
  inteligente: { label: 'Inteligente', hint: 'Equilíbrio: até 5 sessões especializadas.' },
  potencia: { label: 'Potência Máxima', hint: 'Até 8 especialistas independentes.' },
  personalizado: { label: 'Personalizado', hint: 'Você define quais papéis compartilham cada sessão.' },
};
export const TOOL: Record<string, string> = {
  'read:analysis': 'Lê diagnóstico', 'read:snapshot': 'Lê código (como dado)', 'write:memory': 'Escreve memória',
  'write:workcopy': 'Altera cópia de trabalho', 'exec:sandbox': 'Executa no sandbox', 'plan:infra': 'Propõe operações',
};
