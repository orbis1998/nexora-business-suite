export function supabaseUrl() {
  return import.meta.env.VITE_SUPABASE_URL ?? "";
}

export function supabaseAnonKey() {
  return import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";
}

export function isSupabaseConfigured() {
  return Boolean(supabaseUrl() && supabaseAnonKey());
}
