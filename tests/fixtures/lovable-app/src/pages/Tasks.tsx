import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
export default function Tasks() {
  useEffect(() => {
    supabase.from('tasks').select('*').order('created_at');
    supabase.from('profiles').select('id, name');
    supabase.rpc('complete_task', { task_id: 1 });
    supabase.storage.from('avatars').upload('a.png', new Blob());
    supabase.functions.invoke('ai-summarize', { body: {} });
    const ch = supabase.channel('tasks').on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {}).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);
  return <main>{import.meta.env.VITE_APP_TITLE}</main>;
}
