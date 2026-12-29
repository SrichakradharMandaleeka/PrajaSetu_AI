import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLIC_KEY, SUPABASE_URL } from '../src/supabaseClient.js';

const RESOLVED_URL = (process.env['SUPABASE_URL'] || SUPABASE_URL).trim();
const RESOLVED_KEY = (
  process.env['SUPABASE_PUBLIC_KEY'] ||
  process.env['VITE_SUPABASE_ANON_KEY'] ||
  SUPABASE_PUBLIC_KEY
).trim();

export function createSupabaseAnonClient(): SupabaseClient {
  return createClient(RESOLVED_URL, RESOLVED_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function createSupabaseForToken(accessToken: string): SupabaseClient {
  return createClient(RESOLVED_URL, RESOLVED_KEY, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function isMissingSchemaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code ?? '');
  const message = String((error as { message?: unknown }).message ?? '');
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === '42883' ||
    message.includes('schema cache') ||
    message.includes('does not exist')
  );
}

export const CATEGORY_DEPT_CODE_MAP: Record<string, string> = {
  'Public Infrastructure': 'MAUD',
  'Water and Sanitation': 'WRS',
  Electricity: 'ENERGY',
  Healthcare: 'HEALTH',
  Education: 'EDU',
  Agriculture: 'AGRI',
  'Public Safety': 'SAFETY',
  'Government Schemes': 'WELFARE',
  'Legal Assistance': 'LEGAL',
  'Other Public Grievances': 'GEN',
};
