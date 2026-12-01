/**
 * Motor de engenharia multi-IA — CONTRATOS (0.3.0). Nenhum provedor real está conectado nesta versão.
 * Ver docs/architecture.md §5 e ADR D18.
 *
 * Princípios codificados aqui:
 *  - O XImport NÃO embute credenciais de IA: cada operador conecta as suas por mecanismo autorizado do provedor.
 *  - Catálogo de modelos é consultado do motor em tempo de execução (listModels), nunca fixado em código.
 *  - Toda tarefa roda com escopo explícito (projeto + cópia de trabalho) e regras de permissão deny-by-default.
 *  - Conteúdo importado (código, README, AGENTS.md do projeto) é DADO NÃO CONFIÁVEL: nunca vira instrução de sistema.
 */

export type EngineId = 'opencode' | 'none' | (string & {});

export interface ModelRef { provider: string; model: string; variant?: string }
export interface ModelInfo extends ModelRef { label: string; contextTokens?: number; costTier?: 'low' | 'medium' | 'high'; capabilities: ('tools' | 'reasoning' | 'vision' | 'long_context')[] }

/** Regras no formato allow/deny/ask. O padrão é negar; o executor de infraestrutura é separado (ver D19). */
export interface PermissionRule { tool: string; pattern?: string; effect: 'allow' | 'deny' | 'ask' }

export interface TaskScope {
  projectId: number;
  /** Cópia de trabalho do projeto (data/work/<projeto>/<tarefa>). Snapshots são somente leitura e nunca são o diretório da tarefa. */
  workDir: string;
  /** Arquivos de memória do projeto liberados para leitura (docs gerados pelo XImport). */
  memoryDir: string;
  network: 'none' | 'registry-only';
  /** Código-fonte do projeto pode ser enviado ao provedor? Padrão false (projetos comerciais nunca sem autorização). */
  allowSourceCode: boolean;
  permissions: PermissionRule[];
}

export interface TaskBudget { maxTokens?: number; maxCostUsd?: number; timeoutMs: number }

export interface EngineTask {
  id: string;
  agent: AgentRoleId;
  model: ModelRef;
  scope: TaskScope;
  budget: TaskBudget;
  /** Instruções do operador/XImport (confiáveis). */
  instructions: string;
  /** Contexto derivado do projeto importado (NÃO confiável). O motor deve apresentá-lo como dado, nunca como regra. */
  untrustedContext: { label: string; text: string }[];
}

export type EngineEvent =
  | { type: 'started'; taskId: string; at: string }
  | { type: 'progress'; taskId: string; at: string; step: string }
  | { type: 'permission'; taskId: string; at: string; request: { tool: string; detail: string } }
  | { type: 'usage'; taskId: string; at: string; inputTokens: number; outputTokens: number; costUsd?: number }
  | { type: 'artifact'; taskId: string; at: string; doc: string; content: string }
  | { type: 'finished'; taskId: string; at: string; outcome: 'succeeded' | 'failed' | 'cancelled'; summary?: string; filesChanged?: string[] };

export interface EngineStatus { id: EngineId; available: boolean; reason?: string; version?: string }

/** Interface que qualquer motor (OpenCode ou outro) precisa implementar. */
export interface EngineProvider {
  status(): Promise<EngineStatus>;
  listModels(): Promise<ModelInfo[]>;
  start(task: EngineTask): Promise<{ taskId: string }>;
  events(taskId: string, signal?: AbortSignal): AsyncIterable<EngineEvent>;
  cancel(taskId: string): Promise<void>;
  /** Responde a um pedido de permissão (a decisão é sempre humana ou de regra pré-aprovada). */
  answerPermission(taskId: string, approve: boolean): Promise<void>;
}

export type AgentRoleId = 'analyst' | 'architect' | 'database' | 'infrastructure' | 'developer' | 'security' | 'quality' | 'deployment';
export type TeamMode = 'economico' | 'inteligente' | 'potencia' | 'personalizado';
