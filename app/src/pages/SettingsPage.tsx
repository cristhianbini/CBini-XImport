import { useEffect, useState } from 'react';
import { HardDrive, ShieldCheck, SlidersHorizontal, Lock, Server } from 'lucide-react';
import type { HealthData, StorageInfo } from '../../../api/contract.ts';
import { HeaderBar, Panel, Chip, LoadingDots, Meter, ErrorBox } from '../components/ui';
import { api } from '../lib/api';
import { useAuth, ChangePasswordForm } from '../components/AuthGate';
import { Button } from '../components/ui';
import { bytes, duration } from '../lib/format';

interface StorageResp { usedBytes: number; logicalLimitBytes: number; logicalDefaultBytes: number; storage: StorageInfo; queue: { running: number; waiting: number } }
interface SettingsResp { settings: { scope: string; scope_id: string; key: string; value: unknown; updated_by: string; updated_at: string }[]; limits: Record<string, number>; maxUploadBytes: number; maxConcurrentImports: number }

const LIMIT_LABEL: Record<string, [string, (n: number) => string]> = {
  maxArchiveBytes: ['Tamanho máximo do ZIP', bytes], maxTotalBytes: ['Total descompactado', bytes], maxEntries: ['Máximo de arquivos', (n) => n.toLocaleString('pt-BR')],
  maxFileBytes: ['Tamanho máximo por arquivo', bytes], maxRatio: ['Razão de compressão máxima', (n) => `${n}:1`], maxDepth: ['Profundidade de pastas', String],
  maxPathLength: ['Comprimento de caminho', (n) => `${n} caracteres`], timeoutMs: ['Tempo máximo de importação', duration], maxSensitiveBytes: ['Tamanho máx. de .env lido (só nomes)', bytes],
  ratioMinBytes: ['Razão aplicada a partir de', bytes],
};

export function SettingsPage({ health }: { health: HealthData | null }) {
  const [storage, setStorage] = useState<StorageResp | null>(null);
  const [settings, setSettings] = useState<SettingsResp | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sessMsg, setSessMsg] = useState<string | null>(null);
  const auth = useAuth();

  useEffect(() => {
    void api.get<StorageResp>('/api/storage').then((r) => (r.ok ? setStorage(r.data) : setErr(r.message)));
    void api.get<SettingsResp>('/api/settings').then((r) => (r.ok ? setSettings(r.data) : setErr(r.message)));
  }, []);
  const st = storage?.storage;

  return (
    <div>
      <HeaderBar title="Configurações" subtitle="Limites vigentes e estado operacional. Alterações de limite exigem aprovação humana e ficam registradas na auditoria." />
      {err && <div className="mb-4"><ErrorBox>{err}</ErrorBox></div>}

      <div className="grid xl:grid-cols-2 gap-6">
        {auth?.state.mode === 'password' && auth.state.user && (
          <Panel>
            <h3 className="text-[13.5px] font-semibold mb-1">Minha conta</h3>
            <p className="text-[12px] text-[color:var(--color-text-muted)] mb-4">{auth.state.user.name ?? ''} · {auth.state.user.email} · papel: {auth.state.user.role === 'admin' ? 'administrador' : auth.state.user.role === 'operator' ? 'operador' : 'leitura'}</p>
            <ChangePasswordForm onDone={() => {}} />
            <div className="mt-5 pt-4 border-t border-[color:var(--color-line)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="text-[color:var(--color-text-muted)]">Saiu de outro computador sem encerrar a sessão?</span>
              <Button onClick={() => void api.post<{ revoked: number }>('/api/auth/sessions/revoke-others').then((r) => setSessMsg(r.ok ? `${r.data.revoked} sessão(ões) encerrada(s).` : r.message))}>Encerrar outras sessões</Button>
              {sessMsg && <span className="w-full text-[color:var(--color-ok)]">{sessMsg}</span>}
            </div>
          </Panel>
        )}
        <Panel>
          <h3 className="text-[13.5px] font-semibold flex items-center gap-2 mb-4"><HardDrive size={14} className="text-[color:var(--color-cat-6)]" /> Armazenamento</h3>
          {!st ? <LoadingDots label="Carregando" /> : (
            <div className="space-y-4 text-[12.5px]">
              <div>
                <div className="flex flex-wrap justify-between gap-2 mb-1"><span>Limite lógico (aplicação)</span><span className="tabular-nums">{bytes(st.usedBytes)} / {bytes(st.logicalLimitBytes)}</span></div>
                <Meter label="Uso lógico" parts={[{ value: st.usedBytes, color: 'var(--color-brand)' }, { value: Math.max(0, st.logicalLimitBytes - st.usedBytes), color: 'transparent' }]} />
              </div>
              <div>
                <div className="flex flex-wrap justify-between gap-2 mb-1"><span>Volume físico</span><span className="tabular-nums">{bytes(st.physicalFreeBytes)} livres de {bytes(st.physicalTotalBytes)}</span></div>
                <Meter label="Uso físico" parts={[{ value: st.physicalTotalBytes - st.physicalFreeBytes, color: 'var(--color-cat-6)' }, { value: st.reserveBytes, color: 'var(--color-warn)', title: 'reserva' }, { value: Math.max(0, st.physicalFreeBytes - st.reserveBytes), color: 'transparent' }]} />
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                <KV k="Disponível efetivo" v={bytes(st.effectiveRemainingBytes)} />
                <KV k="Restrição ativa" v={st.limitedBy === 'logical' ? 'limite lógico' : 'disco físico'} />
                <KV k="Reserva mínima" v={bytes(st.reserveBytes)} />
                <KV k="Limite padrão" v={bytes(storage!.logicalDefaultBytes)} />
              </dl>
              <p className="text-[11.5px] text-[color:var(--color-text-muted)] leading-relaxed">Vale sempre o menor entre o limite lógico e o espaço físico livre menos a reserva. Snapshots idênticos são armazenados uma única vez.</p>
            </div>
          )}
        </Panel>

        <Panel>
          <h3 className="text-[13.5px] font-semibold flex items-center gap-2 mb-4"><Server size={14} className="text-[color:var(--color-cat-2)]" /> Operação</h3>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-[12.5px]">
            <KV k="Versão" v={health ? `v${health.version}` : '—'} />
            <KV k="Regras de análise" v={health?.rulesVersion ?? '—'} />
            <KV k="Acesso" v={health ? (health.authMode === 'password' ? 'contas locais (senha)' : health.usingCloudflareAccess ? 'Cloudflare Access' : 'local (loopback + túnel SSH)') : '—'} />
            <KV k="Rede de saída" v={health ? (health.netOffline ? 'desativada (offline)' : 'somente GitHub público') : '—'} />
            <KV k="Importações simultâneas" v={settings ? String(settings.maxConcurrentImports) : '—'} />
            <KV k="Fila agora" v={storage ? `${storage.queue.running} em execução · ${storage.queue.waiting} aguardando` : '—'} />
            <KV k="Upload máximo" v={settings ? bytes(settings.maxUploadBytes) : '—'} />
            <KV k="Em execução há" v={health ? duration(health.uptimeMs) : '—'} />
          </dl>
        </Panel>

        <Panel>
          <h3 className="text-[13.5px] font-semibold flex items-center gap-2 mb-4"><SlidersHorizontal size={14} className="text-[color:var(--color-cat-4)]" /> Limites de importação (vigentes)</h3>
          {!settings ? <LoadingDots label="Carregando" /> : (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-[12.5px]">
              {Object.entries(settings.limits).map(([k, v]) => <KV key={k} k={LIMIT_LABEL[k]?.[0] ?? k} v={LIMIT_LABEL[k]?.[1](v) ?? String(v)} />)}
            </dl>
          )}
          {settings && settings.settings.length > 0 && (
            <details className="mt-4 text-[12px]">
              <summary className="cursor-pointer text-[color:var(--color-text-muted)]">Parâmetros persistidos ({settings.settings.length})</summary>
              <ul className="mt-2 space-y-2">
                {settings.settings.map((s) => (
                  <li key={s.scope + s.scope_id + s.key} className="x-panel p-2">
                    <div className="flex flex-wrap items-center gap-2"><Chip>{s.scope}{s.scope_id ? `:${s.scope_id}` : ''}</Chip><span className="x-mono x-break">{s.key}</span></div>
                    <pre className="x-mono text-[11px] text-[color:var(--color-text-muted)] mt-1 whitespace-pre-wrap x-break">{typeof s.value === 'object' ? JSON.stringify(s.value, null, 1) : String(s.value)}</pre>
                    <div className="text-[10.5px] text-[color:var(--color-text-subtle)] mt-1">por {s.updated_by}</div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Panel>

        <Panel>
          <h3 className="text-[13.5px] font-semibold flex items-center gap-2 mb-4"><ShieldCheck size={14} className="text-[color:var(--color-ok)]" /> Proteções em vigor</h3>
          <ul className="space-y-2 text-[12.5px] text-[color:var(--color-text-muted)]">
            {[
              'Código importado nunca é executado: análise 100% estática.',
              'Snapshots imutáveis com manifesto SHA-256; reanálise verifica a integridade antes de ler.',
              '.env e chaves nunca entram no snapshot; só nomes de variáveis são registrados.',
              'Auditoria append-only com hash encadeado.',
              'CSP default-src self, frame-ancestors none, noindex/nofollow.',
              'Servidor em loopback; acesso remoto apenas por túnel SSH ou Cloudflare Access (falha fechada).',
              'Isolamento LÓGICO entre projetos (por snapshot). Isolamento efetivo (sandbox) ainda não existe — nada é executado.',
            ].map((t) => <li key={t} className="flex gap-2"><Lock size={12} className="mt-0.5 shrink-0 text-[color:var(--color-ok)]" />{t}</li>)}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10.5px] uppercase tracking-wider text-[color:var(--color-text-subtle)]">{k}</dt>
      <dd className="text-[13px] font-medium tabular-nums x-break">{v}</dd>
    </div>
  );
}
