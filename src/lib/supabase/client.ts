import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";

export function createClient() {
  const envUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const envKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (
    (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") &&
    (!envUrl || !envKey)
  ) {
    throw new Error("Missing Supabase environment configuration in production.");
  }

  const supabaseUrl = envUrl || "https://placeholder.supabase.co";
  const supabaseKey = envKey || "placeholder-anon-key";

  return createBrowserClient<Database>(supabaseUrl, supabaseKey);
}
