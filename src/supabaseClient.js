import { createClient } from "@supabase/supabase-js";

// Paste your Supabase Project URL below
export const SUPABASE_URL = "https://fropfpgfapthqhmgyqjw.supabase.co";

// Paste your Supabase public/publishable key below (never use a service_role secret key here)
export const SUPABASE_PUBLIC_KEY = "sb_publishable_WmvDT1nOSnlcaFUB2-k2Lw_hZsbsoy8";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY);
