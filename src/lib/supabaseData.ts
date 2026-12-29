import { supabase } from '../supabaseClient.js';
import type {
  Department,
  LanguageMode,
  PriorityLevel,
  StatusHistoryEntry,
  Ticket,
  TicketStatus,
} from '../types';

interface TicketRow {
  ticket_id: string;
  user_id: string;
  original_complaint: string;
  description: string;
  category: string;
  department: string;
  district: string | null;
  constituency: string | null;
  ward: string;
  location: string;
  priority: PriorityLevel;
  priority_reason: string;
  status: TicketStatus;
  photo_data_url: string | null;
  photo_path: string | null;
  status_history: StatusHistoryEntry[];
  is_demo: boolean;
  created_at: string;
}

const missingTablesLogged = new Set<string>();

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: string }).code;
  const message = String((error as { message?: string }).message ?? '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    message.includes('schema cache') ||
    message.includes('does not exist')
  );
}

function logMissingTableOnce(tableName: string): void {
  if (missingTablesLogged.has(tableName)) return;
  missingTablesLogged.add(tableName);
  console.info(
    `Supabase table "${tableName}" has not been created yet. Run supabase/schema.sql in your Supabase SQL Editor to enable cloud sync; using local data in the meantime.`
  );
}

function rowToTicket(row: TicketRow): Ticket {
  return {
    id: row.ticket_id,
    originalComplaint: row.original_complaint,
    description: row.description,
    category: row.category,
    department: row.department as Department,
    district: row.district ?? undefined,
    constituency: row.constituency ?? undefined,
    ward: row.ward,
    location: row.location,
    priority: row.priority,
    priorityReason: row.priority_reason,
    createdAt: row.created_at,
    status: row.status,
    photoDataUrl: row.photo_data_url ?? undefined,
    photoPath: row.photo_path ?? undefined,
    statusHistory: Array.isArray(row.status_history) ? row.status_history : [],
    isDemo: row.is_demo,
  };
}

function ticketToRow(ticket: Ticket, userId: string) {
  return {
    user_id: userId,
    ticket_id: ticket.id,
    original_complaint: ticket.originalComplaint,
    description: ticket.description,
    category: ticket.category,
    department: ticket.department,
    district: ticket.district ?? null,
    constituency: ticket.constituency ?? null,
    ward: ticket.ward,
    location: ticket.location,
    priority: ticket.priority,
    priority_reason: ticket.priorityReason,
    status: ticket.status,
    photo_data_url: ticket.photoPath ? null : (ticket.photoDataUrl ?? null),
    photo_path: ticket.photoPath ?? null,
    status_history: ticket.statusHistory,
    is_demo: Boolean(ticket.isDemo),
    created_at: ticket.createdAt,
  };
}

async function getCurrentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

// READ: Load all tickets belonging to the authenticated user.
// Returns null if the Supabase table has not been created yet (PGRST205).
export async function loadUserTickets(): Promise<Ticket[] | null> {
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const { data, error } = await supabase
    .from('tickets')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.tickets');
      return null;
    }
    throw error;
  }
  return ((data ?? []) as TicketRow[]).map(rowToTicket);
}

// COUNT: Fetch real count of tickets for the currently authenticated user
export async function getUserTicketsCount(): Promise<number | null> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return null;

  const { count, error } = await supabase
    .from('tickets')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id);

  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.tickets');
      return null;
    }
    throw error;
  }

  return count ?? 0;
}

// CREATE: Save one or more new tickets for the authenticated user
export async function createTickets(newTickets: Ticket[]): Promise<Ticket[]> {
  const userId = await getCurrentUserId();
  if (!userId || newTickets.length === 0) return [];

  const payload = newTickets.map((t) => ticketToRow(t, userId));

  const { data, error } = await supabase
    .from('tickets')
    .upsert(payload, { onConflict: 'user_id,ticket_id' })
    .select('*');

  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.tickets');
      return [];
    }
    throw error;
  }
  return ((data ?? []) as TicketRow[]).map(rowToTicket);
}

// UPDATE: Update status and history (or other fields) for a user's ticket
export async function updateTicket(
  ticketId: string,
  updates: {
    status?: TicketStatus;
    statusHistory?: StatusHistoryEntry[];
    priority?: PriorityLevel;
    priorityReason?: string;
    description?: string;
    photoPath?: string | null;
  }
): Promise<Ticket | null> {
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const patch: Record<string, unknown> = {};
  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.statusHistory !== undefined) patch.status_history = updates.statusHistory;
  if (updates.priority !== undefined) patch.priority = updates.priority;
  if (updates.priorityReason !== undefined) patch.priority_reason = updates.priorityReason;
  if (updates.description !== undefined) patch.description = updates.description;
  if (updates.photoPath !== undefined) patch.photo_path = updates.photoPath;

  const { data, error } = await supabase
    .from('tickets')
    .update(patch)
    .eq('user_id', userId)
    .eq('ticket_id', ticketId)
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.tickets');
      return null;
    }
    throw error;
  }
  return data ? rowToTicket(data as TicketRow) : null;
}

// DELETE: Remove a single ticket belonging to the authenticated user
export async function deleteTicket(ticketId: string): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) return;

  const { error } = await supabase
    .from('tickets')
    .delete()
    .eq('user_id', userId)
    .eq('ticket_id', ticketId);

  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.tickets');
      return;
    }
    throw error;
  }
}

// DELETE ALL: Clear all tickets belonging to the authenticated user
export async function deleteAllUserTickets(): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) return;

  const { error } = await supabase.from('tickets').delete().eq('user_id', userId);
  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.tickets');
      return;
    }
    throw error;
  }
}

// READ preference: Load authenticated user's preferred language
export async function loadUserLanguage(): Promise<LanguageMode | null> {
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const { data, error } = await supabase
    .from('user_preferences')
    .select('preferred_language')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.user_preferences');
      return null;
    }
    throw error;
  }
  const lang = data?.preferred_language;
  if (lang === 'telugu' || lang === 'tenglish' || lang === 'english') {
    return lang;
  }
  return null;
}

// UPSERT preference: Save authenticated user's preferred language
export async function saveUserLanguage(language: LanguageMode): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) return;

  const { error } = await supabase
    .from('user_preferences')
    .upsert({ user_id: userId, preferred_language: language }, { onConflict: 'user_id' });

  if (error) {
    if (isMissingTableError(error)) {
      logMissingTableOnce('public.user_preferences');
      return;
    }
    throw error;
  }
}
