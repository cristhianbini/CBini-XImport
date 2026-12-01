import { supabase } from '@/integrations/supabase/client';
export default function Auth() {
  supabase.auth.onAuthStateChange(() => {});
  const login = (email: string, password: string) => supabase.auth.signInWithPassword({ email, password });
  const signup = (email: string, password: string) => supabase.auth.signUp({ email, password });
  const google = () => supabase.auth.signInWithOAuth({ provider: 'google' });
  return <button onClick={() => { login('a', 'b'); signup('a', 'b'); google(); supabase.auth.signOut(); }}>Entrar</button>;
}
