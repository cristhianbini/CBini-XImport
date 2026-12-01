import type { DepsReport, Finding, PackageRef, ScanFile } from './types.ts';

const SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;
const LIFECYCLE = ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish', 'prepublishOnly'];
const MAX_LOCK_BYTES = 10 * 1024 * 1024;

const isSupabasePkg = (n: string) => n === 'supabase' || n.startsWith('@supabase/');
const isLovablePkg = (n: string) => n === 'lovable-tagger' || n === 'gpt-engineer' || n.startsWith('@lovable');

/** Análise ESTÁTICA de manifestos e lockfiles. Nada é instalado ou executado. */
export async function analyzeDeps(files: ScanFile[], texts: Map<string, string>): Promise<{ report: DepsReport; findings: Finding[] }> {
  const findings: Finding[] = [];
  const report: DepsReport = { packages: [], packageManager: null, lockfiles: [], installScripts: [], lockInstallScriptPackages: 0, nonRegistryDeps: [] };

  for (const [file, text] of texts) {
    if (!/(^|\/)package\.json$/.test(file)) continue;
    let pkg: Record<string, unknown>;
    try { pkg = JSON.parse(text); } catch {
      findings.push({ code: 'deps.invalid_manifest', detector: 'deps', severity: 'low', category: 'dependency', title: 'package.json inválido', file });
      continue;
    }
    for (const section of SECTIONS) {
      const deps = pkg[section];
      if (!deps || typeof deps !== 'object') continue;
      for (const [name, version] of Object.entries(deps as Record<string, unknown>)) {
        const v = String(version);
        report.packages.push({ file, name, version: v, section, supabase: isSupabasePkg(name), lovable: isLovablePkg(name) } satisfies PackageRef);
        if (/^(git\+|git:|github:|https?:|ssh:)/.test(v) || /^[\w-]+\/[\w.-]+(#.*)?$/.test(v)) {
          report.nonRegistryDeps.push({ file, name });
          findings.push({ code: 'deps.non_registry', detector: 'deps', severity: 'high', category: 'dependency', title: `Dependência fora do registro npm: ${name}`, file, detail: 'Instala código de URL/repositório arbitrário.', recommendation: 'Substitua por versão publicada e revisada antes de qualquer instalação.' });
        } else if (/^(file:|link:)/.test(v)) {
          findings.push({ code: 'deps.local_path', detector: 'deps', severity: 'low', category: 'dependency', title: `Dependência local: ${name}`, file });
        }
      }
    }
    const scripts = pkg.scripts;
    if (scripts && typeof scripts === 'object') {
      for (const s of LIFECYCLE) {
        if (typeof (scripts as Record<string, unknown>)[s] === 'string') {
          report.installScripts.push({ file, script: s });
          findings.push({ code: 'deps.lifecycle_script', detector: 'deps', severity: 'medium', category: 'dependency', title: `Script de ciclo de vida "${s}" no projeto`, file, detail: 'Executa automaticamente em npm install.', recommendation: 'Instalar somente em sandbox com --ignore-scripts, após revisão humana.' });
        }
      }
    }
    if (typeof pkg.packageManager === 'string') report.packageManager = pkg.packageManager.split('@')[0];
  }

  for (const f of files) {
    const base = f.path.slice(f.path.lastIndexOf('/') + 1);
    if (!['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock'].includes(base)) continue;
    report.lockfiles.push(f.path);
    if (!report.packageManager) report.packageManager = base.startsWith('package-lock') || base.startsWith('npm-') ? 'npm' : base.startsWith('pnpm') ? 'pnpm' : base.startsWith('yarn') ? 'yarn' : 'bun';
    if (base === 'package-lock.json' && f.size <= MAX_LOCK_BYTES) {
      try {
        const lock = JSON.parse((await f.read()).toString('utf8'));
        const pk = (lock.packages ?? {}) as Record<string, { hasInstallScript?: boolean; resolved?: string }>;
        let scripts = 0; let foreign = 0;
        for (const [k, v] of Object.entries(pk)) {
          if (k === '') continue;
          if (v.hasInstallScript) scripts++;
          if (v.resolved && !/^https:\/\/registry\.npmjs\.org\//.test(v.resolved)) foreign++;
        }
        report.lockInstallScriptPackages += scripts;
        if (scripts > 0) findings.push({ code: 'deps.lock_install_scripts', detector: 'deps', severity: 'info', category: 'dependency', title: `${scripts} pacote(s) transitivo(s) com script de instalação`, file: f.path, detail: 'Motivo pelo qual a instalação futura deve usar --ignore-scripts e sandbox.' });
        if (foreign > 0) findings.push({ code: 'deps.lock_foreign_registry', detector: 'deps', severity: 'medium', category: 'dependency', title: `${foreign} pacote(s) resolvido(s) fora de registry.npmjs.org`, file: f.path, recommendation: 'Revisar a origem de cada pacote antes de instalar.' });
      } catch { /* lockfile ilegível: ignorado */ }
    }
  }
  if (report.packages.length > 0 && report.lockfiles.length === 0) findings.push({ code: 'deps.no_lockfile', detector: 'deps', severity: 'low', category: 'dependency', title: 'Sem lockfile: versões não reproduzíveis' });
  if (new Set(report.lockfiles.map((l) => l.replace(/.*\//, ''))).size > 1) findings.push({ code: 'deps.multiple_lockfiles', detector: 'deps', severity: 'low', category: 'dependency', title: 'Mais de um gerenciador de pacotes (lockfiles múltiplos)' });

  findings.push({ code: 'deps.audit_not_run', detector: 'deps', severity: 'info', category: 'dependency', title: 'Auditoria de vulnerabilidades não executada', detail: 'A análise é estática e offline. npm audit não é garantia de segurança e só deve ser usado como uma das fontes, dentro do sandbox futuro.' });
  return { report, findings };
}

const SECTION_RANK: Record<PackageRef['section'], number> = { dependencies: 0, devDependencies: 1, peerDependencies: 2, optionalDependencies: 3 };

/**
 * Declaração canônica de cada pacote: manifesto raiz antes dos aninhados, depois seção (dependencies > dev > peer > optional).
 * Stack e inventário usam ESTE índice — antes cada um escolhia a versão de um jeito e os relatórios divergiam.
 */
export function declaredIndex(packages: PackageRef[]): Map<string, PackageRef> {
  const depth = (f: string) => (f === 'package.json' ? 0 : f.split('/').length);
  const idx = new Map<string, PackageRef>();
  for (const p of packages) {
    const cur = idx.get(p.name);
    if (!cur || depth(p.file) < depth(cur.file) || (depth(p.file) === depth(cur.file) && SECTION_RANK[p.section] < SECTION_RANK[cur.section])) idx.set(p.name, p);
  }
  return idx;
}
