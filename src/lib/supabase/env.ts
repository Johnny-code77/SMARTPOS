/** Public Supabase settings. The anon key is designed to be public; access is enforced by Row Level Security.
 *  The service-role key must NEVER be imported into any file that can reach the browser. */
export function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. See docs/SETUP.md.");
  return { url, key };
}
