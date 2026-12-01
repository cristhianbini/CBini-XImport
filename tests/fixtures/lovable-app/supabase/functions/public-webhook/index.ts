import { createClient } from "npm:@supabase/supabase-js@2";
Deno.serve(() => {
  const c = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return new Response("ok");
});
