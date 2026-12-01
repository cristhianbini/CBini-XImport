export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

export interface ScanFile {
  path: string;
  size: number;
  read(): Promise<Buffer>;
}

export interface SensitiveInput { path: string; kind: 'env' | 'key'; names?: string[]; withValue?: string[] }

export interface InventoryEntry { path: string; size: number; category: string; language: string | null }

/**
 * Classe de credencial (somente para category = 'secret'):
 * public_key = publicável por design (anon/publishable); private_secret = segredo do servidor;
 * admin_token = privilégio administrativo (ignora autorização, ex.: service_role); example = placeholder/arquivo de exemplo;
 * env_reference = apenas referência a variável; unknown = padrão genérico que depende de validação humana.
 */
export type CredentialClass = 'public_key' | 'private_secret' | 'admin_token' | 'example' | 'env_reference' | 'unknown';

/** Achado. NUNCA contém valores de segredos: apenas tipo, arquivo e linha. */
export interface Finding {
  code: string;
  detector: string;
  severity: Severity;
  category: string;
  title: string;
  file?: string;
  line?: number;
  detail?: string;
  recommendation?: string;
  credentialClass?: CredentialClass;
}

export type Confidence = 'high' | 'medium' | 'low';
/** observed = visto em arquivo; inferred = deduzido por convenção; needs_validation = depende de verificação posterior. */
export type Basis = 'observed' | 'inferred' | 'needs_validation';
export interface Evidence { file?: string; line?: number; detail: string }

export interface Detection {
  id: string;
  label: string;
  kind: 'rendering' | 'framework' | 'runtime' | 'service' | 'integration' | 'structure';
  confidence: Confidence;
  basis: Basis;
  evidence: Evidence[];
  note?: string;
}

export interface ArchitectureReport {
  rendering: 'spa' | 'ssr' | 'ssg' | 'hybrid' | 'static' | 'api_only' | 'unknown';
  renderingConfidence: Confidence;
  renderingBasis: Basis;
  summary: string;
  detections: Detection[];
  monorepo: { detected: boolean; tools: string[]; packages: string[] };
  externalHosts: { host: string; files: number }[];
}

export interface TechItem {
  id: string;
  name: string;
  category: 'framework' | 'build' | 'language' | 'styling' | 'ui' | 'state' | 'routing' | 'forms' | 'validation' | 'charts' | 'utility'
    | 'backend' | 'orm' | 'database' | 'payments' | 'ai' | 'messaging' | 'monitoring' | 'testing' | 'platform' | 'runtime' | 'infra';
  /** Versão do pacote principal; ausente quando só pacotes auxiliares foram declarados. */
  version?: string;
  /** Versão de CADA pacote associado (SDKs distintos nunca são agregados). Ausente em análises < 0.4. */
  versions?: { package: string; version: string }[];
  packages: string[];
  components: number;
  usedInFiles: number;
  evidence: string[];
  portability: 'portable' | 'adapt' | 'replace' | 'remove';
  effort: Effort;
  risk?: string;
  note?: string;
  basis: Basis;
}

export interface PackageRef { file: string; name: string; version: string; section: 'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies'; supabase: boolean; lovable: boolean }

export interface DepsReport {
  packages: PackageRef[];
  packageManager: string | null;
  lockfiles: string[];
  installScripts: { file: string; script: string }[];
  lockInstallScriptPackages: number;
  nonRegistryDeps: { file: string; name: string }[];
}

export interface StackReport {
  languages: Record<string, number>;
  frameworks: { name: string; version?: string; evidence: string }[];
  buildTool: string | null;
  roles: { frontend: boolean; backend: boolean; database: string[]; apis: string[] };
  lovable: { detected: boolean; evidence: string[] };
}

export interface SupabaseReport {
  detected: boolean;
  confidence: 'none' | 'low' | 'medium' | 'high';
  evidence: string[];
  projectIdPresent: boolean;
  generatedClientFiles: string[];
  auth: { used: boolean; methods: string[]; oauthProviders: string[]; files: string[] };
  data: { tables: Record<string, number>; rpcs: string[]; files: number };
  storage: { used: boolean; buckets: string[] };
  realtime: { used: boolean; files: string[] };
  functions: { names: string[]; invokedFromClient: string[]; envNames: string[]; lovableAiGateway: boolean; remoteImports: string[]; noJwtVerification: string[] };
  sql: {
    files: number;
    /** Somente arquivos em supabase/migrations/ (os demais .sql podem ser seeds, testes ou scripts avulsos). Ausente < 0.4. */
    migrationFiles?: number;
    tables: string[]; rlsTables: string[]; policies: { name: string; table: string }[];
    functions: string[]; securityDefiner: string[]; authTriggers: string[];
    extensions: string[]; cronJobs: number; httpFromDb: boolean; vault: boolean;
    storageBuckets: string[]; storagePolicies: number; realtimeTables: string[];
    authUidRefs: number; authUsersRefs: number; rolesModel: boolean;
  };
}

export interface EnvRef {
  name: string;
  sources: ('dotenv' | 'vite' | 'node' | 'deno')[];
  locations: { file: string; line?: number }[];
  definedInDotenv: boolean;
  dotenvHasValue: boolean;
  clientExposed: boolean;
  supabaseRelated: boolean;
  /** public_client = exposta ao navegador e não sensível; secret_exposed = sensível COM prefixo público; server_secret; server_config. */
  classification: 'public_client' | 'secret_exposed' | 'server_secret' | 'server_config';
  /** Declarada somente em arquivo de exemplo (.env.example etc.). */
  exampleOnly: boolean;
}

export type CapabilityState = 'compatible' | 'adaptation' | 'blocking' | 'unknown' | 'not_used';
export type Effort = 'none' | 'S' | 'M' | 'L';

export interface Capability {
  id: string;
  label: string;
  state: CapabilityState;
  effort: Effort;
  summary: string;
  evidence: string[];
  alternatives: { aplus: string; selfhosted: string };
}

export interface Diagnostic {
  rulesVersion: string;
  overall: CapabilityState;
  capabilities: Capability[];
  limitations: string[];
}

export interface PlanStep {
  id: string;
  phase: number;
  phaseTitle: string;
  title: string;
  description: string;
  capability: string | null;
  effort: Effort;
  requiresApproval: boolean;
}

export interface ScanResult {
  schemaVersion: 1;
  rulesVersion: string;
  inventory: InventoryEntry[];
  stats: { files: number; bytes: number; byCategory: Record<string, number>; languageBytes?: Record<string, number> };
  stack: StackReport;
  /** Ausentes em análises anteriores à regra 0.3.0 (dados antigos no banco). */
  architecture?: ArchitectureReport;
  technologies?: TechItem[];
  deps: DepsReport;
  supabase: SupabaseReport;
  env: EnvRef[];
  findings: Finding[];
  diagnostic: Diagnostic;
  plan: PlanStep[];
  /** Fases não aplicáveis e o motivo. Ausente < 0.4. */
  planNotes?: string[];
  skippedSensitive: { path: string; kind: 'env' | 'key' }[];
}
