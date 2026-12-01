/**
 * Contrato HTTP entre a API e o painel. SOMENTE tipos (apagados na compilação).
 * O frontend importa este arquivo com `import type`, então qualquer divergência de formato
 * quebra o type-check dos dois lados — foi a ausência disso que deixou a 0.2.x exibir dados errados.
 */
import type {
  ArchitectureReport, Capability, CapabilityState, EnvRef, Finding, PlanStep, StackReport, SupabaseReport, TechItem, DepsReport,
} from '../scan/types.ts';

export type { ArchitectureReport, Capability, CapabilityState, EnvRef, Finding, PlanStep, TechItem };

export interface ApiError { code: string; message?: string; [k: string]: unknown }

export interface SeverityCounts { critical: number; high: number; medium: number; low: number; info: number }

export interface StorageInfo {
  logicalLimitBytes: number; usedBytes: number; logicalRemainingBytes: number;
  physicalTotalBytes: number; physicalFreeBytes: number; reserveBytes: number;
  effectiveRemainingBytes: number; limitedBy: 'logical' | 'physical';
}

export type AuthMode = 'local' | 'password' | 'cf-access';
export interface HealthData {
  ok: true; version: string; rulesVersion: string; uptimeMs: number; storage: StorageInfo; usingCloudflareAccess: boolean; netOffline: boolean; authMode: AuthMode;
  /** Versão/commit realmente em execução e do painel servido; uiMatches=false indica bundle desatualizado. */
  build: { server: { version: string; commit: string | null; committedAt: string | null; source: string }; ui: { version: string | null; commit: string | null; builtAt: string | null } | null; uiMatches: boolean | null };
}
export interface AuthState { mode: AuthMode; needsSetup: boolean; user: { email: string; name: string | null; role: 'admin' | 'operator' | 'viewer'; mustChangePassword: boolean } | null }

export interface ProjectListItem {
  id: number; slug: string; name: string; sourceType: 'github' | 'zip'; sourceRef: string | null; state: string;
  createdAt: string; updatedAt: string; versions: number; currentSnapshotId: number | null;
  overall: CapabilityState | null; rulesVersion: string | null; files: number; bytes: number; findings: SeverityCounts;
  /** Outros projetos com conteúdo idêntico ao da versão vigente (possível duplicidade). */
  sameContentAs: number;
  /** Data em que foi para a lixeira (null = ativo). */
  archivedAt: string | null;
}

export interface VersionItem { id: number; contentHash: string; totalBytes: number; fileCount: number; createdAt: string; importId: number; current: boolean; sharedWith: number }

export interface ImportStep { state: string; at: string }
export interface ImportItem {
  id: number; kind: 'github' | 'zip'; ref: string | null; name: string | null; mode: 'new' | 'version';
  state: 'queued' | 'fetching' | 'validating' | 'extracting' | 'scanning' | 'reporting' | 'completed' | 'failed' | 'rejected';
  outcome: 'created' | 'new_version' | 'unchanged' | null; failureCode: string | null; failureMessage: string | null;
  projectId: number | null; projectSlug: string | null; projectName: string | null;
  startedAt: string; finishedAt: string | null; durationMs: number | null; elapsedMs: number;
  bytes: number | null; fileCount: number | null; commitSha: string | null; contentHash: string | null; steps: ImportStep[];
}

export interface DependencyRow { name: string; version: string; section: string; file: string; supabase: boolean; lovable: boolean }

export interface DiagnosticView {
  rulesVersion: string; overall: CapabilityState; capabilities: Capability[]; limitations: string[];
  stats: { files: number; bytes: number; byCategory: Record<string, number>; languageBytes?: Record<string, number> };
  stack: StackReport; supabase: SupabaseReport; deps: Omit<DepsReport, 'packages'>;
  architecture: ArchitectureReport | null; technologies: TechItem[] | null; planNotes: string[];
  /** true quando o diagnóstico foi gerado por regras anteriores às atuais (sugere reanálise). */
  stale: boolean;
}

export interface SnapshotAnalysis {
  snapshot: VersionItem;
  dependencies: DependencyRow[]; findings: Finding[]; env: EnvRef[]; plan: PlanStep[];
  diagnostic: DiagnosticView | null;
}

export interface DuplicateCandidate { projectId: number; slug: string; name: string; reason: 'same_source' | 'same_archive' | 'same_content'; sourceRef: string | null; createdAt: string; currentSnapshotHash: string | null; versions: number }

export interface ProjectDetail {
  project: { id: number; slug: string; name: string; sourceType: 'github' | 'zip'; sourceRef: string | null; state: string; createdAt: string; updatedAt: string; targetModality: string | null; archivedAt: string | null };
  versions: VersionItem[];
  current: SnapshotAnalysis | null;
  imports: ImportItem[];
  related: DuplicateCandidate[];
  deletionImpact: { snapshots: number; exclusiveHashes: string[]; sharedHashes: string[]; reclaimableBytes: number };
}

export interface AuditEventItem { id: number; ts: string; actor: string; action: string; targetType: string | null; targetId: string | null; outcome: string }

export interface OverviewData {
  version: string; rulesVersion: string;
  projects: { total: number; github: number; zip: number; stale: number };
  imports: { total: number; running: number; completed: number; failed: number; rejected: number; lastAt: string | null };
  findings: SeverityCounts; overall: Partial<Record<CapabilityState, number>>;
  storage: StorageInfo; recent: AuditEventItem[];
}

export interface ImportAccepted { importId: number; state: ImportItem['state'] }
export interface DuplicateConflict extends ApiError { code: 'DUPLICATE'; candidates: DuplicateCandidate[] }

// ---- Central de Engenharia (0.4.0) -------------------------------------------
import type { AgentRole, Tool } from '../engine/agents.ts';
import type { AgentRoleId, ModelInfo, TeamMode } from '../engine/types.ts';
import type { MissionState, TaskState } from '../engine/missions.ts';
export type { AgentRole, AgentRoleId, ModelInfo, TeamMode, MissionState, TaskState, Tool };

export interface ProviderItem { id: string; kind: 'opencode'; label: string; baseUrl: string; authEnv: string | null; enabled: boolean; lastCheckAt: string | null; lastStatus: string | null; models: number }
export interface CatalogModel { providerId: string; modelRef: string; label: string; info: ModelInfo; fetchedAt: string }
export interface AssignmentItem { roleId: AgentRoleId; providerId: string | null; modelRef: string | null; enabled: boolean; scope: 'global' | 'project' }
export interface MissionSummary {
  id: number; kind: 'migration' | 'evolution'; requestId: number | null; projectSlug: string; projectName: string; title: string; mode: TeamMode; state: MissionState; engine: string;
  createdAt: string; updatedAt: string; sessions: number; tasks: Partial<Record<TaskState, number>>; total: number;
}
export interface EngineOverview {
  engine: { available: boolean; reason: string }; sandboxAvailable: boolean;
  roles: AgentRole[]; groups: Record<'economico' | 'inteligente' | 'potencia', AgentRoleId[][]>;
  providers: ProviderItem[]; assignments: AssignmentItem[]; models: CatalogModel[];
  missions: MissionSummary[]; pendingApprovals: number; usage: { tokensIn: number; tokensOut: number; costUsd: number };
}
export interface MissionTask {
  key: string; planStep: string | null; title: string; description: string; role: AgentRoleId; session: number; phase: number; phaseTitle: string;
  dependsOn: string[]; tools: Tool[]; requiresApproval: boolean; effort: string; state: TaskState; blockedReason: string | null;
  evidence: string | null; filesChanged: string[]; tests: string | null; result: string | null; startedAt: string | null; finishedAt: string | null; updatedAt: string;
}
export interface MissionEvent { id: number; at: string; actor: string; type: string; taskKey: string | null; detail: string | null; tokensIn: number | null; tokensOut: number | null; costUsd: number | null }
export interface MissionDetail extends MissionSummary {
  budget: { maxTokens?: number; maxCostUsd?: number };
  sessionsDetail: { index: number; roles: AgentRoleId[]; providerId: string | null; modelRef: string | null }[];
  tasksList: MissionTask[]; events: MissionEvent[];
  runs: EngineRunItem[];
  execution: { enabled: boolean; reason: string | null; shareCode: boolean };
}
export interface EngineRunItem { id: number; taskKey: string; engine: string; modelRef: string | null; state: string; startedAt: string; finishedAt: string | null; tokensIn: number; tokensOut: number; costUsd: number; summary: string | null; error: string | null }
export interface MemoryIndexItem { doc: string; title: string; version: number; versions: number; source: 'deterministic' | 'operator' | 'agent' | null; author: string | null; updatedAt: string | null }

// ---- FreeValue (0.4.0) ---------------------------------------------------------
import type { LicensePayload } from '../freevalue/license.ts';
import type { WallEntry } from '../freevalue/wall.ts';
export type { LicensePayload, WallEntry };
export interface FreeValueStatus {
  product: string; version: string; installationId: string; publicKeys: number;
  license: { state: 'not_activated' | 'homologation' | 'active' | 'invalid'; reason?: string; payload?: LicensePayload };
  licenseServer: { available: boolean; plannedUrl: string; reason: string };
}
export interface WallResponse { source: 'central' | 'demo' | 'none'; syncedAt: string | null; entries: WallEntry[] }

// ---- Engenharia Evolutiva (0.5.0) ----------------------------------------------
import type { Divergence, EvolutionCategory, BaselineKind } from '../engine/evolution.ts';
export type { Divergence, EvolutionCategory, BaselineKind };
export interface BaselineItem { id: number; snapshotId: number; kind: BaselineKind; label: string | null; notes: string | null; source: 'import' | 'operator' | 'deploy'; recordedBy: string; recordedAt: string; contentHash: string }
export interface EvolutionRequestItem {
  id: number; title: string; description: string; category: EvolutionCategory; categoryLabel: string; priority: 'low' | 'normal' | 'high' | 'critical';
  baseBaselineId: number | null; state: 'planned' | 'in_progress' | 'completed' | 'rejected' | 'cancelled'; missionId: number | null; divergence: Divergence;
  createdBy: string; createdAt: string; updatedAt: string;
}
export interface EvolutionOverview {
  categories: Record<EvolutionCategory, string>; baselines: BaselineItem[]; versions: { id: number; contentHash: string; createdAt: string; fileCount: number }[];
  currentSnapshotId: number | null; defaultBaseId: number | null; published: BaselineItem | null; defaultDivergence: Divergence; requests: EvolutionRequestItem[];
}
export interface SnapshotDiffView { from: number; to: number; added: string[]; removed: string[]; modified: string[]; unchanged: number; counts: { added: number; removed: number; modified: number } }

// ---- Adaptação, sandbox e implantação (0.6.0) ----
export type { Readiness, Check as ReadinessCheck } from '../adapt/readiness.ts';
export type { Change as AdaptationChange } from '../adapt/transforms.ts';
export type { JobResult } from '../sandbox/spool.ts';
import type { Readiness as AdaptReadiness } from '../adapt/readiness.ts';
import type { Change as AdaptChange } from '../adapt/transforms.ts';
import type { JobResult as SandboxJobResult } from '../sandbox/spool.ts';
export type SandboxJobState = 'awaiting_approval' | 'queued' | 'running' | 'succeeded' | 'failed' | 'rejected' | 'cancelled';
export interface AdaptationItem { id: number; snapshotId: number; contentHash: string; stack: string; changes: AdaptChange[]; envNames: string[]; createdBy: string; createdAt: string }
export interface SandboxJobItem {
  id: number; adaptationId: number; kind: 'build' | 'deploy' | 'rollback'; mode: 'simulate' | 'apply'; buildJobId: number | null; state: SandboxJobState; verified: boolean;
  requestedBy: string; decidedBy: string | null; decidedAt: string | null; createdAt: string; finishedAt: string | null; result: SandboxJobResult | null;
}
export interface RunnerStatus { connected: boolean; lastSeen: string | null; version: string | null; podman: string | null; rootless: boolean | null; reason: string | null }
export interface AdaptationOverview {
  snapshotId: number | null; readiness: AdaptReadiness | null; adaptations: AdaptationItem[]; jobs: SandboxJobItem[]; runner: RunnerStatus;
  port: number; release: { artifactHash: string; url: string; jobId: number; at: string } | null;
}
export interface AdaptationDiff { adaptationId: number; files: { file: string; action: string; reason: string; lines: { op: ' ' | '+' | '-'; text: string }[]; truncated: boolean }[] }
