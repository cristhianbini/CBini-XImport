/**
 * Política do sandbox (docs/sandbox.md, D36/D39): monta o comando `podman run` de um contêiner ROOTLESS a partir de uma
 * especificação e RECUSA qualquer coisa fora da política. Puro (não executa nada) — testado adversarialmente.
 * Invariantes: nunca socket Docker/Podman; montagens só dentro das raízes permitidas; rede negada por padrão;
 * sistema de arquivos raiz somente leitura; sem capabilities; sem novos privilégios; limites de memória/CPU/PIDs;
 * imagem previamente baixada pelo operador (--pull=never) e da lista permitida; publicação de porta só no loopback.
 */
import path from 'node:path';

export interface Mount { host: string; container: string; readonly: boolean }
export interface Limits { memoryMb: number; cpus: number; pids: number; tmpfsMb: number }
export interface ContainerSpec {
  name: string;
  image: string;
  command: string[];
  workdir: string;
  mounts: Mount[];
  /** 'none' (padrão) | 'pasta' (somente para servir a aplicação publicada no loopback) | rede nomeada do operador (proxy de registro). */
  network: 'none' | 'pasta' | { named: string };
  env: Record<string, string>;
  limits: Limits;
  publish?: { hostPort: number; containerPort: number };
  detach?: boolean;
}
export interface PolicyConfig { allowedRoots: string[]; allowedImages: string[]; maxLimits: Limits }

export const DEFAULT_LIMITS: Limits = { memoryMb: 1024, cpus: 1, pids: 256, tmpfsMb: 512 };
export const MAX_LIMITS: Limits = { memoryMb: 2048, cpus: 2, pids: 512, tmpfsMb: 1024 };

export class PolicyError extends Error {}
const deny = (m: string): never => { throw new PolicyError(m); };

const NAME = /^ximport-[a-z0-9][a-z0-9-]{0,60}$/;
const IMAGE = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[\w][\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/;
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,80}$/;
const SECRETISH = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API_?KEY|SERVICE_ROLE|AUTH)/i;
const FORBIDDEN_PATH = /(docker|podman)\.sock|\/var\/run\b|^\/run\b|^\/proc\b|^\/sys\b|^\/dev\b|^\/etc\b|^\/root\b|^\/boot\b/;
const NET_NAME = /^ximport-[a-z0-9-]{1,40}$/;

function checkHostPath(p: string, roots: string[]): void {
  if (!path.isAbsolute(p) || path.normalize(p) !== p || p.includes('\0') || p.split('/').includes('..')) deny(`Caminho de montagem inválido: ${p}`);
  if (FORBIDDEN_PATH.test(p)) deny(`Montagem proibida: ${p}`);
  if (!roots.some((r) => p === r || p.startsWith(`${r}/`))) deny(`Montagem fora das raízes permitidas: ${p}`);
}

export function buildRunArgs(spec: ContainerSpec, cfg: PolicyConfig): string[] {
  if (!NAME.test(spec.name)) deny(`Nome de contêiner inválido: ${spec.name}`);
  if (!IMAGE.test(spec.image) || !cfg.allowedImages.includes(spec.image)) deny(`Imagem fora da lista permitida: ${spec.image}`);
  if (!spec.command.length || spec.command.some((a) => typeof a !== 'string' || a.includes('\0') || a.length > 4096)) deny('Comando inválido.');
  if (!/^\/[a-z0-9/_-]{1,100}$/.test(spec.workdir)) deny('Diretório de trabalho do contêiner inválido.');
  for (const r of cfg.allowedRoots) if (!path.isAbsolute(r) || r === '/' || FORBIDDEN_PATH.test(r)) deny(`Raiz permitida inválida: ${r}`);
  const l = spec.limits, mx = cfg.maxLimits;
  for (const k of ['memoryMb', 'cpus', 'pids', 'tmpfsMb'] as const) if (!(l[k] > 0) || l[k] > mx[k]) deny(`Limite ${k} fora da política (máx. ${mx[k]}).`);

  const args = ['run', '--rm', '--pull=never', `--name=${spec.name}`, '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
    `--memory=${l.memoryMb}m`, `--memory-swap=${l.memoryMb}m`, `--cpus=${l.cpus}`, `--pids-limit=${l.pids}`,
    `--tmpfs=/tmp:rw,nosuid,nodev,size=${l.tmpfsMb}m,mode=1777`, '--ulimit=nofile=4096:4096', '--no-hosts', '--init', `--workdir=${spec.workdir}`];
  if (spec.detach) args.splice(1, 1, '--detach');

  if (spec.network === 'none') args.push('--network=none');
  else if (spec.network === 'pasta') { if (!spec.publish) deny('Rede só é concedida para publicar a aplicação no loopback.'); args.push('--network=pasta'); }
  else { if (!NET_NAME.test(spec.network.named)) deny('Rede nomeada inválida (esperado ximport-*).'); args.push(`--network=${spec.network.named}`); }

  if (spec.publish) {
    const { hostPort, containerPort } = spec.publish;
    if (!Number.isInteger(hostPort) || hostPort < 1024 || hostPort > 65535 || !Number.isInteger(containerPort) || containerPort < 1024 || containerPort > 65535) deny('Porta inválida.');
    args.push(`--publish=127.0.0.1:${hostPort}:${containerPort}`);
  }
  for (const m of spec.mounts) {
    checkHostPath(m.host, cfg.allowedRoots);
    if (!/^\/[a-z0-9/_.-]{1,100}$/.test(m.container) || m.container.split('/').includes('..') || /^\/(proc|sys|dev|etc|usr|bin|lib|sbin)\b/.test(m.container)) deny(`Destino de montagem inválido: ${m.container}`);
    if (m.host.includes(',') || m.container.includes(',')) deny('Vírgula em caminho de montagem.');
    args.push(`--mount=type=bind,src=${m.host},dst=${m.container}${m.readonly ? ',ro' : ''}`);
  }
  for (const [k, v] of Object.entries(spec.env)) {
    if (!ENV_KEY.test(k)) deny(`Variável inválida: ${k}`);
    if (SECRETISH.test(k)) deny(`Variável com nome de credencial não é repassada ao sandbox: ${k}`);
    if (/[\0\r\n]/.test(v) || v.length > 2000) deny(`Valor inválido para ${k}`);
    args.push(`--env=${k}=${v}`);
  }
  args.push(spec.image, ...spec.command);
  return args;
}

/** Caminho relativo seguro dentro de um diretório (saída do build). */
export function safeRelative(rel: string): string {
  const n = path.posix.normalize(rel).replace(/\/+$/, '');
  if (!n || n === '.' || n.startsWith('/') || n.split('/').includes('..') || !/^[\w./-]{1,120}$/.test(n)) throw new PolicyError(`Caminho relativo inválido: ${rel}`);
  return n;
}
