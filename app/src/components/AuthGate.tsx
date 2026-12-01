import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { KeyRound, LogIn, ShieldCheck, UserPlus } from 'lucide-react';
import type { AuthState } from '../../../api/contract.ts';
import { api } from '../lib/api';
import { Logo } from './Sidebar';
import { Button, ErrorBox, Field, TextInput } from './ui';

interface AuthCtx { state: AuthState; refresh: () => Promise<void>; logout: () => Promise<void> }
const Ctx = createContext<AuthCtx | null>(null);
export const useAuth = () => useContext(Ctx);

/**
 * Portão de autenticação. Modo local (desenvolvimento em loopback) e Cloudflare Access passam direto;
 * no modo password exige sessão. Escuta o evento `ximport:auth` (disparado pelo cliente HTTP em 401) para voltar ao login.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    const r = await api.get<AuthState>('/api/auth/state');
    if (r.ok) { setState(r.data); setError(null); } else setError(r.message);
  }, []);
  const logout = useCallback(async () => { await api.post('/api/auth/logout'); await refresh(); }, [refresh]);
  useEffect(() => {
    void refresh();
    const h = () => { void refresh(); };
    window.addEventListener('ximport:auth', h);
    return () => window.removeEventListener('ximport:auth', h);
  }, [refresh]);

  if (!state) return <Center>{error ? <ErrorBox>{error}</ErrorBox> : <p className="text-[13px] text-[color:var(--color-text-muted)]">Conectando…</p>}</Center>;
  if (state.mode === 'password') {
    if (state.needsSetup) return <Center><SetupForm onDone={refresh} /></Center>;
    if (!state.user) return <Center><LoginForm onDone={refresh} /></Center>;
    if (state.user.mustChangePassword) return <Center><ChangePasswordForm forced onDone={refresh} /></Center>;
  }
  return <Ctx.Provider value={{ state, refresh, logout }}>{children}</Ctx.Provider>;
}

function Center({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="x-card w-full max-w-[420px] p-7">
        <div className="flex items-center gap-3 mb-6"><Logo /><div><div className="text-[15px] font-semibold">CBini XImport</div><div className="text-[11px] text-[color:var(--color-text-subtle)]">Seu código. Seu servidor. Sua autonomia.</div></div></div>
        {children}
      </div>
    </div>
  );
}

function LoginForm({ onDone }: { onDone: () => Promise<void> }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setErr(null);
    const r = await api.post('/api/auth/login', { email, password });
    setBusy(false);
    if (r.ok) { setPassword(''); await onDone(); } else setErr(r.message);
  };
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h1 className="text-[17px] font-semibold flex items-center gap-2"><LogIn size={16} className="text-[color:var(--color-brand)]" /> Entrar</h1>
      <Field label="E-mail"><TextInput type="email" value={email} onChange={setEmail} autoFocus /></Field>
      <Field label="Senha"><TextInput type="password" value={password} onChange={setPassword} /></Field>
      {err && <ErrorBox>{err}</ErrorBox>}
      <Button type="submit" variant="primary" loading={busy} disabled={!email || !password}>Entrar</Button>
      <p className="text-[11.5px] text-[color:var(--color-text-subtle)]">Esqueceu a senha? Quem administra o servidor pode gerar uma senha temporária com <span className="x-mono">npm run admin reset-password &lt;e-mail&gt;</span>.</p>
    </form>
  );
}

function SetupForm({ onDone }: { onDone: () => Promise<void> }) {
  const [token, setToken] = useState(''); const [name, setName] = useState(''); const [email, setEmail] = useState('');
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    if (password !== confirm) { setErr('As senhas não conferem.'); return; }
    setBusy(true); setErr(null);
    const r = await api.post('/api/auth/setup', { token: token.trim(), name, email, password });
    setBusy(false);
    if (r.ok) await onDone(); else setErr(r.message);
  };
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h1 className="text-[17px] font-semibold flex items-center gap-2"><UserPlus size={16} className="text-[color:var(--color-brand)]" /> Configuração inicial</h1>
      <p className="text-[12.5px] text-[color:var(--color-text-muted)] leading-relaxed">Crie a conta de administrador. Não existe senha padrão: use o <strong>token de configuração</strong> gerado no servidor (arquivo <span className="x-mono">bootstrap-token</span> no diretório de dados, mostrado pelo instalador). Ele vale uma única vez por 24 h.</p>
      <Field label="Token de configuração"><TextInput value={token} onChange={setToken} autoFocus /></Field>
      <Field label="Seu nome"><TextInput value={name} onChange={setName} /></Field>
      <Field label="E-mail"><TextInput type="email" value={email} onChange={setEmail} /></Field>
      <Field label="Senha" hint="Mínimo de 12 caracteres, com ao menos três tipos (minúsculas, maiúsculas, números, símbolos)."><TextInput type="password" value={password} onChange={setPassword} /></Field>
      <Field label="Confirme a senha"><TextInput type="password" value={confirm} onChange={setConfirm} /></Field>
      {err && <ErrorBox>{err}</ErrorBox>}
      <Button type="submit" variant="primary" loading={busy} disabled={!token || !name || !email || !password}>Criar administrador</Button>
    </form>
  );
}

export function ChangePasswordForm({ forced, onDone }: { forced?: boolean; onDone: () => Promise<void> | void }) {
  const [current, setCurrent] = useState(''); const [next, setNext] = useState(''); const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  const submit = async () => {
    if (next !== confirm) { setErr('As senhas não conferem.'); return; }
    setBusy(true); setErr(null); setOk(null);
    const r = await api.post<{ revokedSessions: number }>('/api/auth/password', { current, next });
    setBusy(false);
    if (r.ok) { setOk(`Senha alterada. ${r.data.revokedSessions} outra(s) sessão(ões) encerrada(s).`); setCurrent(''); setNext(''); setConfirm(''); await onDone(); } else setErr(r.message);
  };
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2 className="text-[15px] font-semibold flex items-center gap-2"><KeyRound size={15} className="text-[color:var(--color-brand)]" /> {forced ? 'Defina uma nova senha' : 'Alterar senha'}</h2>
      {forced && <p className="text-[12.5px] text-[color:var(--color-text-muted)]">Sua senha foi redefinida pelo administrador do servidor. Escolha uma senha nova para continuar.</p>}
      <Field label={forced ? 'Senha temporária' : 'Senha atual'}><TextInput type="password" value={current} onChange={setCurrent} /></Field>
      <Field label="Nova senha" hint="Mínimo de 12 caracteres, três tipos de caracteres."><TextInput type="password" value={next} onChange={setNext} /></Field>
      <Field label="Confirme a nova senha"><TextInput type="password" value={confirm} onChange={setConfirm} /></Field>
      {err && <ErrorBox>{err}</ErrorBox>}
      {ok && <p className="text-[12.5px] text-[color:var(--color-ok)] flex items-center gap-1.5"><ShieldCheck size={13} />{ok}</p>}
      <Button type="submit" variant="primary" loading={busy} disabled={!current || !next}>Salvar nova senha</Button>
    </form>
  );
}
