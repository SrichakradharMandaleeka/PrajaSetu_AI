-- Run this SQL in your Supabase project: SQL Editor -> New query -> Run

create extension if not exists "pgcrypto";

-- Auto-update updated_at timestamps
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- =====================================================================
-- 1. Legacy/Preferences/File Tracking tables (kept compatible)
-- =====================================================================

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ticket_id text not null,
  original_complaint text not null,
  description text not null,
  category text not null,
  department text not null,
  district text,
  constituency text,
  ward text not null default '',
  location text not null default '',
  priority text not null check (priority in ('Critical', 'High', 'Normal')),
  priority_reason text not null default '',
  status text not null default 'Pending' check (status in ('Pending', 'In Progress', 'Resolved')),
  photo_data_url text,
  photo_path text,
  status_history jsonb not null default '[]'::jsonb,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, ticket_id)
);

alter table public.tickets
  add column if not exists photo_path text;

create index if not exists idx_tickets_user_created
  on public.tickets (user_id, created_at desc);

drop trigger if exists set_tickets_updated_at on public.tickets;
create trigger set_tickets_updated_at
  before update on public.tickets
  for each row execute function public.handle_updated_at();

alter table public.tickets enable row level security;

drop policy if exists "Users can view own tickets" on public.tickets;
create policy "Users can view own tickets"
  on public.tickets for select using (auth.uid() = user_id);
drop policy if exists "Users can insert own tickets" on public.tickets;
create policy "Users can insert own tickets"
  on public.tickets for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update own tickets" on public.tickets;
create policy "Users can update own tickets"
  on public.tickets for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own tickets" on public.tickets;
create policy "Users can delete own tickets"
  on public.tickets for delete using (auth.uid() = user_id);

create table if not exists public.user_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  preferred_language text not null default 'tenglish'
    check (preferred_language in ('telugu', 'tenglish', 'english')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_user_preferences_updated_at on public.user_preferences;
create trigger set_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.handle_updated_at();

alter table public.user_preferences enable row level security;

drop policy if exists "Users can view own preferences" on public.user_preferences;
create policy "Users can view own preferences"
  on public.user_preferences for select using (auth.uid() = user_id);
drop policy if exists "Users can insert own preferences" on public.user_preferences;
create policy "Users can insert own preferences"
  on public.user_preferences for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update own preferences" on public.user_preferences;
create policy "Users can update own preferences"
  on public.user_preferences for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own preferences" on public.user_preferences;
create policy "Users can delete own preferences"
  on public.user_preferences for delete using (auth.uid() = user_id);

create table if not exists public.uploaded_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  feature_name text not null,
  item_id text not null,
  file_name text not null,
  file_path text not null unique,
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_uploaded_files_user_feature_item
  on public.uploaded_files (user_id, feature_name, item_id, created_at desc);

drop trigger if exists set_uploaded_files_updated_at on public.uploaded_files;
create trigger set_uploaded_files_updated_at
  before update on public.uploaded_files
  for each row execute function public.handle_updated_at();

alter table public.uploaded_files enable row level security;

drop policy if exists "Users can view own uploaded files" on public.uploaded_files;
create policy "Users can view own uploaded files"
  on public.uploaded_files for select using (auth.uid() = user_id);
drop policy if exists "Users can insert own uploaded files" on public.uploaded_files;
create policy "Users can insert own uploaded files"
  on public.uploaded_files for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update own uploaded files" on public.uploaded_files;
create policy "Users can update own uploaded files"
  on public.uploaded_files for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own uploaded files" on public.uploaded_files;
create policy "Users can delete own uploaded files"
  on public.uploaded_files for delete using (auth.uid() = user_id);

-- =====================================================================
-- 2. PrajaSetu AI Unified Citizen & Government Schema
--    Shared by Citizen Portal and Government Administrative Portal
--    Protected by Row Level Security (RLS) + Realtime enabled
-- =====================================================================

-- 2.1 Departments
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  code text not null unique,
  description text not null default '',
  head_user_id uuid references auth.users(id) on delete set null,
  jurisdiction_district text,
  sla_hours integer not null default 72 check (sla_hours > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_departments_updated_at on public.departments;
create trigger set_departments_updated_at
  before update on public.departments
  for each row execute function public.handle_updated_at();

-- 2.2 Profiles (RBAC: citizen | government_officer | department_head | super_admin)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  phone text,
  role text not null default 'citizen'
    check (role in ('citizen', 'government_officer', 'department_head', 'super_admin')),
  department_id uuid references public.departments(id) on delete set null,
  district text,
  constituency text,
  jurisdiction text,
  preferred_language text not null default 'english'
    check (preferred_language in ('telugu', 'tenglish', 'english')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- 2.3 Staff Invitations (Pre-authorized Gov Officers/Heads before first sign-up)
create table if not exists public.staff_invitations (
  email text primary key,
  full_name text not null default '',
  role text not null default 'government_officer'
    check (role in ('government_officer', 'department_head', 'super_admin')),
  department_id uuid references public.departments(id) on delete set null,
  district text,
  jurisdiction text,
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_staff_invitations_updated_at on public.staff_invitations;
create trigger set_staff_invitations_updated_at
  before update on public.staff_invitations
  for each row execute function public.handle_updated_at();

-- Safe RBAC helper functions (SECURITY DEFINER prevents recursive RLS checks)
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'citizen');
$$;

create or replace function public.current_user_department_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select department_id from public.profiles where id = auth.uid();
$$;

create or replace function public.current_user_jurisdiction()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jurisdiction, district) from public.profiles where id = auth.uid();
$$;

create or replace function public.is_gov_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() in ('government_officer', 'department_head', 'super_admin');
$$;

-- Prevent citizens from escalating their own role/department via direct updates
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.current_user_role() <> 'super_admin' then
    new.role := old.role;
    new.department_id := old.department_id;
    new.is_active := old.is_active;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_role on public.profiles;
create trigger trg_protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- Auto-create profile on auth.users signup (applies staff_invitations if email was pre-authorized)
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_inv public.staff_invitations%rowtype;
  v_has_inv boolean := false;
begin
  v_email := lower(trim(coalesce(new.email, '')));
  if v_email <> '' then
    select * into v_inv from public.staff_invitations where lower(email) = v_email limit 1;
    v_has_inv := found;
  end if;

  insert into public.profiles (id, email, full_name, role, department_id, district, jurisdiction)
  values (
    new.id,
    v_email,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      case when v_has_inv then nullif(trim(v_inv.full_name), '') else null end,
      nullif(split_part(v_email, '@', 1), ''),
      'Citizen'
    ),
    case when v_has_inv then v_inv.role else 'citizen' end,
    case when v_has_inv then v_inv.department_id else null end,
    case when v_has_inv then v_inv.district else null end,
    case when v_has_inv then v_inv.jurisdiction else null end
  )
  on conflict (id) do nothing;

  if v_has_inv and v_inv.role = 'department_head' and v_inv.department_id is not null then
    update public.departments
    set head_user_id = new.id
    where id = v_inv.department_id and head_user_id is null;
  end if;

  return new;
end;
$$;

do $$
begin
  drop trigger if exists on_auth_user_created on auth.users;
  create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_auth_user();
exception
  when insufficient_privilege or others then
    raise notice 'Skipped auth.users trigger (ensure_my_profile() RPC handles profile creation): %', sqlerrm;
end $$;

-- Idempotent profile loader/creator for authenticated users (handles pre-schema accounts too)
create or replace function public.ensure_my_profile()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_meta jsonb;
  v_inv public.staff_invitations%rowtype;
  v_has_inv boolean := false;
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if found then
    return v_profile;
  end if;

  select lower(trim(coalesce(email, ''))), raw_user_meta_data
  into v_email, v_meta
  from auth.users
  where id = v_uid;

  if v_email <> '' then
    select * into v_inv from public.staff_invitations where lower(email) = v_email limit 1;
    v_has_inv := found;
  end if;

  insert into public.profiles (id, email, full_name, role, department_id, district, jurisdiction)
  values (
    v_uid,
    coalesce(nullif(v_email, ''), v_uid::text || '@citizen.local'),
    coalesce(
      nullif(trim(v_meta ->> 'full_name'), ''),
      case when v_has_inv then nullif(trim(v_inv.full_name), '') else null end,
      nullif(split_part(coalesce(v_email, ''), '@', 1), ''),
      'Citizen'
    ),
    case when v_has_inv then v_inv.role else 'citizen' end,
    case when v_has_inv then v_inv.department_id else null end,
    case when v_has_inv then v_inv.district else null end,
    case when v_has_inv then v_inv.jurisdiction else null end
  )
  on conflict (id) do update set email = excluded.email
  returning * into v_profile;

  return v_profile;
end;
$$;

-- Check if any Super Admin exists yet
create or replace function public.has_any_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(select 1 from public.profiles where role = 'super_admin' and is_active = true);
$$;

-- 2.4 Grievances
create table if not exists public.grievances (
  id text primary key,
  citizen_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  assigned_officer_id uuid references public.profiles(id) on delete set null,
  title text not null,
  description text not null,
  category text not null check (category in (
    'Legal Assistance', 'Healthcare', 'Education', 'Agriculture',
    'Public Infrastructure', 'Water and Sanitation', 'Electricity',
    'Government Schemes', 'Public Safety', 'Other Public Grievances'
  )),
  subcategory text,
  district text,
  constituency text,
  ward text,
  locality text,
  latitude double precision,
  longitude double precision,
  priority text not null default 'Normal' check (priority in ('Critical', 'High', 'Normal')),
  priority_reason text,
  status text not null default 'Submitted' check (status in (
    'Submitted', 'AI Analysed', 'Under Review', 'Assigned to Department',
    'In Progress', 'Action Taken', 'Resolved',
    'Additional Information Required', 'Rejected', 'Reopened'
  )),
  rejection_reason text,
  input_mode text not null default 'text' check (input_mode in ('text', 'voice')),
  language text not null default 'english' check (language in ('telugu', 'tenglish', 'english')),
  ai_summary text,
  sla_due_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_grievances_citizen on public.grievances (citizen_id, created_at desc);
create index if not exists idx_grievances_dept_status on public.grievances (department_id, status);
create index if not exists idx_grievances_officer on public.grievances (assigned_officer_id);

drop trigger if exists set_grievances_updated_at on public.grievances;
create trigger set_grievances_updated_at
  before update on public.grievances
  for each row execute function public.handle_updated_at();

-- Scoped grievance access helper functions
create or replace function public.can_view_grievance(p_grievance_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.grievances g
    where g.id = p_grievance_id
      and (
        g.citizen_id = auth.uid()
        or public.current_user_role() = 'super_admin'
        or (
          public.current_user_role() = 'department_head'
          and public.current_user_department_id() is not null
          and g.department_id = public.current_user_department_id()
        )
        or (
          public.current_user_role() = 'government_officer'
          and (
            g.assigned_officer_id = auth.uid()
            or (public.current_user_department_id() is not null and g.department_id = public.current_user_department_id())
            or (
              public.current_user_jurisdiction() is not null
              and g.district is not null
              and lower(trim(g.district)) = lower(trim(public.current_user_jurisdiction()))
            )
          )
        )
      )
  );
$$;

create or replace function public.can_manage_grievance(p_grievance_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.grievances g
    where g.id = p_grievance_id
      and (
        public.current_user_role() = 'super_admin'
        or (
          public.current_user_role() = 'department_head'
          and public.current_user_department_id() is not null
          and g.department_id = public.current_user_department_id()
        )
        or (
          public.current_user_role() = 'government_officer'
          and (
            g.assigned_officer_id = auth.uid()
            or (public.current_user_department_id() is not null and g.department_id = public.current_user_department_id())
            or (
              public.current_user_jurisdiction() is not null
              and g.district is not null
              and lower(trim(g.district)) = lower(trim(public.current_user_jurisdiction()))
            )
          )
        )
      )
  );
$$;

-- Generate unique sequential grievance IDs (e.g., AP-2026-1001)
create or replace function public.generate_next_grievance_id()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year text := to_char(now(), 'YYYY');
  v_prefix text := 'AP-' || v_year || '-';
  v_max integer := 1000;
  v_num integer;
  v_rec record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  for v_rec in
    select id from public.grievances where id like v_prefix || '%'
  loop
    begin
      v_num := substring(v_rec.id from length(v_prefix) + 1)::integer;
      if v_num > v_max then
        v_max := v_num;
      end if;
    exception when others then
      null;
    end;
  end loop;

  return v_prefix || (v_max + 1)::text;
end;
$$;

-- 2.5 Grievance Documents
create table if not exists public.grievance_documents (
  id uuid primary key default gen_random_uuid(),
  grievance_id text references public.grievances(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  original_name text not null,
  storage_path text not null unique,
  mime_type text not null,
  size_bytes bigint not null default 0,
  document_type text not null default 'supporting_evidence',
  created_at timestamptz not null default now()
);

create index if not exists idx_grievance_docs_grievance on public.grievance_documents (grievance_id);
create index if not exists idx_grievance_docs_owner on public.grievance_documents (owner_id);

-- 2.6 AI Analyses
create table if not exists public.ai_analyses (
  id uuid primary key default gen_random_uuid(),
  grievance_id text not null references public.grievances(id) on delete cascade,
  detected_language text not null default 'english',
  problem_summary text not null,
  recommended_category text not null,
  recommended_subcategory text,
  recommended_department_name text,
  recommended_priority text not null default 'Normal',
  confidence text not null default 'medium',
  confidence_explanation text not null default '',
  relevant_authority text not null default '',
  applicable_procedures jsonb not null default '[]'::jsonb,
  legal_or_policy_notes text not null default '',
  required_documents jsonb not null default '[]'::jsonb,
  missing_questions jsonb not null default '[]'::jsonb,
  solution_steps jsonb not null default '[]'::jsonb,
  english_draft text not null default '',
  telugu_draft text not null default '',
  official_response_draft text not null default '',
  suggested_admin_actions jsonb not null default '[]'::jsonb,
  duplicate_grievance_ids jsonb not null default '[]'::jsonb,
  needs_professional_advice boolean not null default false,
  professional_advice_reason text,
  grounded_sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_analyses_grievance on public.ai_analyses (grievance_id, created_at desc);

-- 2.7 Assignments
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  grievance_id text not null references public.grievances(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete cascade,
  officer_id uuid references public.profiles(id) on delete set null,
  assigned_by_id uuid references public.profiles(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_assignments_grievance on public.assignments (grievance_id, created_at desc);

-- 2.8 Case Updates (Timeline History)
create table if not exists public.case_updates (
  id uuid primary key default gen_random_uuid(),
  grievance_id text not null references public.grievances(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text not null,
  actor_name text not null,
  previous_status text,
  status text not null,
  official_remarks text not null,
  is_public_to_citizen boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_case_updates_grievance on public.case_updates (grievance_id, created_at asc);

-- 2.9 AI Conversations, Messages, Transcripts, Tasks, Forms, Approvals
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  grievance_id text references public.grievances(id) on delete set null,
  title text not null default 'AI Voice Session',
  language text not null default 'english' check (language in ('telugu', 'tenglish', 'english')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_conversations_user on public.ai_conversations (user_id, created_at desc);

drop trigger if exists set_ai_conversations_updated_at on public.ai_conversations;
create trigger set_ai_conversations_updated_at
  before update on public.ai_conversations
  for each row execute function public.handle_updated_at();

create table if not exists public.conversation_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  sender text not null check (sender in ('user', 'ai', 'system')),
  sender_name text not null,
  language text not null default 'english',
  text text not null,
  spoken_reply text,
  input_mode text not null default 'text' check (input_mode in ('text', 'voice')),
  created_at timestamptz not null default now()
);

create index if not exists idx_conv_messages_conv on public.conversation_messages (conversation_id, created_at asc);

create table if not exists public.voice_transcripts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  message_id uuid references public.conversation_messages(id) on delete set null,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  language text not null default 'english',
  raw_transcript text not null,
  edited_transcript text,
  duration_ms integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_voice_transcripts_conv on public.voice_transcripts (conversation_id);

create table if not exists public.ai_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  grievance_id text references public.grievances(id) on delete set null,
  task_type text not null default 'form_assistance',
  title text not null,
  current_stage text not null default 'Understanding Request',
  status text not null default 'active' check (status in ('active', 'paused', 'cancelled', 'completed')),
  plan_summary text,
  collected_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_tasks_user on public.ai_tasks (user_id, created_at desc);

drop trigger if exists set_ai_tasks_updated_at on public.ai_tasks;
create trigger set_ai_tasks_updated_at
  before update on public.ai_tasks
  for each row execute function public.handle_updated_at();

create table if not exists public.task_steps (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ai_tasks(id) on delete cascade,
  step_order integer not null,
  title text not null,
  description text not null default '',
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'skipped', 'cancelled')),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_task_steps_task on public.task_steps (task_id, step_order asc);

create table if not exists public.form_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  category text not null,
  department_name text not null,
  description text not null default '',
  eligibility_notes text not null default '',
  required_documents jsonb not null default '[]'::jsonb,
  official_portal_url text,
  api_connected boolean not null default false,
  fields_schema jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_form_templates_updated_at on public.form_templates;
create trigger set_form_templates_updated_at
  before update on public.form_templates
  for each row execute function public.handle_updated_at();

create table if not exists public.form_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  task_id uuid references public.ai_tasks(id) on delete set null,
  template_id uuid not null references public.form_templates(id) on delete restrict,
  grievance_id text references public.grievances(id) on delete set null,
  filled_data jsonb not null default '{}'::jsonb,
  validation_warnings jsonb not null default '[]'::jsonb,
  missing_fields jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'ready_for_approval', 'awaiting_approval', 'submitted', 'manual_guided', 'cancelled')),
  reference_number text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_form_submissions_user on public.form_submissions (user_id, created_at desc);

drop trigger if exists set_form_submissions_updated_at on public.form_submissions;
create trigger set_form_submissions_updated_at
  before update on public.form_submissions
  for each row execute function public.handle_updated_at();

create table if not exists public.document_extractions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.grievance_documents(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  detected_document_type text not null,
  summary text not null,
  extracted_fields jsonb not null default '{}'::jsonb,
  extracted_facts jsonb not null default '[]'::jsonb,
  missing_fields jsonb not null default '[]'::jsonb,
  inconsistencies jsonb not null default '[]'::jsonb,
  confirmed_by_citizen boolean not null default false,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_doc_extractions_doc on public.document_extractions (document_id);

create table if not exists public.action_approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  task_id uuid references public.ai_tasks(id) on delete cascade,
  grievance_id text references public.grievances(id) on delete set null,
  form_submission_id uuid references public.form_submissions(id) on delete set null,
  action_type text not null,
  title text not null,
  summary text not null,
  destination text not null,
  destination_url text,
  information_to_share text not null,
  can_auto_execute boolean not null default false,
  requires_extra_confirmation boolean not null default false,
  manual_steps jsonb not null default '[]'::jsonb,
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'approved', 'rejected', 'revision_requested', 'cancelled')),
  version integer not null default 1,
  citizen_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_action_approvals_user on public.action_approvals (user_id, created_at desc);

create table if not exists public.action_execution_logs (
  id uuid primary key default gen_random_uuid(),
  approval_id uuid not null references public.action_approvals(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  action_performed text not null,
  execution_status text not null,
  verified boolean not null default false,
  verification_details text,
  created_at timestamptz not null default now()
);

create index if not exists idx_action_exec_logs_approval on public.action_execution_logs (approval_id);

-- 2.18 Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  grievance_id text references public.grievances(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null default 'info',
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user_unread on public.notifications (user_id, read, created_at desc);

-- 2.19 Audit Logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null,
  actor_role text not null,
  entity_type text not null,
  entity_id text not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_entity on public.audit_logs (entity_type, entity_id, created_at desc);

-- 2.20 Citizen Feedback
create table if not exists public.citizen_feedback (
  id uuid primary key default gen_random_uuid(),
  grievance_id text not null unique references public.grievances(id) on delete cascade,
  citizen_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text,
  resolved_satisfactorily boolean not null default true,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- 3. Admin Bootstrap & Staff Authorization RPCs (SECURITY DEFINER)
-- =====================================================================

create or replace function public.claim_initial_super_admin()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if public.has_any_super_admin() then
    raise exception 'A Super Admin account is already registered. Ask an existing Super Admin to grant access.';
  end if;

  perform public.ensure_my_profile();

  update public.profiles
  set role = 'super_admin', updated_at = now()
  where id = v_uid
  returning * into v_profile;

  insert into public.audit_logs (actor_id, actor_name, actor_role, entity_type, entity_id, action, details)
  values (
    v_profile.id,
    v_profile.full_name,
    'super_admin',
    'profile',
    v_profile.id::text,
    'Claimed initial Super Admin role via one-time setup',
    '{}'::jsonb
  );

  return v_profile;
end;
$$;

create or replace function public.authorize_gov_staff(
  p_email text,
  p_full_name text,
  p_role text,
  p_department_id uuid default null,
  p_district text default null,
  p_jurisdiction text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text := public.current_user_role();
  v_actor_dept uuid := public.current_user_department_id();
  v_actor_name text;
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_clean_name text := trim(coalesce(p_full_name, ''));
  v_target_dept uuid;
  v_target_role text := p_role;
  v_existing public.profiles%rowtype;
begin
  if v_actor_id is null or v_actor_role not in ('super_admin', 'department_head') then
    raise exception 'Only Super Admins or Department Heads can authorize government staff.';
  end if;

  if v_clean_email = '' then
    raise exception 'Valid email address is required.';
  end if;

  if v_target_role not in ('government_officer', 'department_head', 'super_admin') then
    raise exception 'Invalid government role specified.';
  end if;

  if v_actor_role = 'department_head' then
    if v_target_role <> 'government_officer' then
      raise exception 'Department Heads can only authorize Government Officers.';
    end if;
    if v_actor_dept is null then
      raise exception 'Your account is not assigned to a department yet.';
    end if;
    v_target_dept := v_actor_dept;
  else
    v_target_dept := p_department_id;
  end if;

  select full_name into v_actor_name from public.profiles where id = v_actor_id;

  select * into v_existing from public.profiles where lower(email) = v_clean_email limit 1;

  if found then
    update public.profiles
    set
      full_name = case when v_clean_name <> '' then v_clean_name else full_name end,
      role = v_target_role,
      department_id = v_target_dept,
      district = coalesce(nullif(trim(p_district), ''), district),
      jurisdiction = coalesce(nullif(trim(p_jurisdiction), ''), jurisdiction),
      updated_at = now()
    where id = v_existing.id
    returning * into v_existing;

    if v_target_role = 'department_head' and v_target_dept is not null then
      update public.departments set head_user_id = v_existing.id where id = v_target_dept;
    end if;

    insert into public.audit_logs (actor_id, actor_name, actor_role, entity_type, entity_id, action, details)
    values (
      v_actor_id,
      coalesce(v_actor_name, 'Admin'),
      v_actor_role,
      'profile',
      v_existing.id::text,
      'Assigned ' || v_target_role || ' role to ' || v_clean_email,
      jsonb_build_object('department_id', v_target_dept)
    );

    return jsonb_build_object('status', 'updated_profile', 'profile_id', v_existing.id);
  else
    insert into public.staff_invitations (email, full_name, role, department_id, district, jurisdiction, invited_by)
    values (v_clean_email, v_clean_name, v_target_role, v_target_dept, nullif(trim(p_district), ''), nullif(trim(p_jurisdiction), ''), v_actor_id)
    on conflict (email) do update set
      full_name = excluded.full_name,
      role = excluded.role,
      department_id = excluded.department_id,
      district = excluded.district,
      jurisdiction = excluded.jurisdiction,
      invited_by = excluded.invited_by,
      updated_at = now();

    insert into public.audit_logs (actor_id, actor_name, actor_role, entity_type, entity_id, action, details)
    values (
      v_actor_id,
      coalesce(v_actor_name, 'Admin'),
      v_actor_role,
      'staff_invitation',
      v_clean_email,
      'Pre-authorized ' || v_target_role || ' invitation for ' || v_clean_email,
      jsonb_build_object('department_id', v_target_dept)
    );

    return jsonb_build_object('status', 'invited', 'email', v_clean_email);
  end if;
end;
$$;

-- =====================================================================
-- 4. Automatic Real-Time Notification Triggers
-- =====================================================================

create or replace function public.notify_on_grievance_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff record;
begin
  -- Notify citizen acknowledgement
  insert into public.notifications (user_id, grievance_id, title, message, type)
  values (
    new.citizen_id,
    new.id,
    'Grievance Submitted: ' || new.id,
    new.category || ' — ' || left(new.title, 180),
    'status'
  );

  -- Notify matching department officers/heads & all super admins
  for v_staff in
    select id from public.profiles
    where is_active = true
      and id <> new.citizen_id
      and (
        role = 'super_admin'
        or (
          role in ('department_head', 'government_officer')
          and new.department_id is not null
          and department_id = new.department_id
        )
      )
  loop
    insert into public.notifications (user_id, grievance_id, title, message, type)
    values (
      v_staff.id,
      new.id,
      'New Grievance: ' || new.id,
      new.category || ' — ' || left(new.title, 180),
      'alert'
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_grievance_insert on public.grievances;
create trigger trg_notify_grievance_insert
  after insert on public.grievances
  for each row execute function public.notify_on_grievance_insert();

create or replace function public.notify_on_case_update_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_grievance public.grievances%rowtype;
  v_staff record;
begin
  select * into v_grievance from public.grievances where id = new.grievance_id;
  if not found then
    return new;
  end if;

  if new.is_public_to_citizen and new.actor_role <> 'citizen' and v_grievance.citizen_id is not null then
    insert into public.notifications (user_id, grievance_id, title, message, type)
    values (
      v_grievance.citizen_id,
      new.grievance_id,
      'Grievance ' || new.grievance_id || ': ' || new.status,
      left(new.official_remarks, 220),
      'status'
    );
  elsif new.actor_role = 'citizen' and new.status = 'Reopened' then
    for v_staff in
      select id from public.profiles
      where is_active = true
        and id <> v_grievance.citizen_id
        and (
          role = 'super_admin'
          or id = v_grievance.assigned_officer_id
          or (v_grievance.department_id is not null and department_id = v_grievance.department_id and role in ('department_head', 'government_officer'))
        )
    loop
      insert into public.notifications (user_id, grievance_id, title, message, type)
      values (
        v_staff.id,
        new.grievance_id,
        'Grievance Reopened: ' || new.grievance_id,
        left(new.official_remarks, 220),
        'alert'
      );
    end loop;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_case_update_insert on public.case_updates;
create trigger trg_notify_case_update_insert
  after insert on public.case_updates
  for each row execute function public.notify_on_case_update_insert();

create or replace function public.notify_on_assignment_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
begin
  if new.officer_id is not null and new.officer_id <> new.assigned_by_id then
    select title into v_title from public.grievances where id = new.grievance_id;
    insert into public.notifications (user_id, grievance_id, title, message, type)
    values (
      new.officer_id,
      new.grievance_id,
      'Grievance Assigned: ' || new.grievance_id,
      coalesce(nullif(trim(new.notes), ''), v_title, 'Assigned for review'),
      'assignment'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_assignment_insert on public.assignments;
create trigger trg_notify_assignment_insert
  after insert on public.assignments
  for each row execute function public.notify_on_assignment_insert();

-- =====================================================================
-- 5. Enable RLS & Define Least-Privilege Policies
-- =====================================================================

alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.staff_invitations enable row level security;
alter table public.grievances enable row level security;
alter table public.grievance_documents enable row level security;
alter table public.ai_analyses enable row level security;
alter table public.assignments enable row level security;
alter table public.case_updates enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.conversation_messages enable row level security;
alter table public.voice_transcripts enable row level security;
alter table public.ai_tasks enable row level security;
alter table public.task_steps enable row level security;
alter table public.form_templates enable row level security;
alter table public.form_submissions enable row level security;
alter table public.document_extractions enable row level security;
alter table public.action_approvals enable row level security;
alter table public.action_execution_logs enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.citizen_feedback enable row level security;

-- Departments: readable by authenticated users; managed by super_admin
drop policy if exists "Departments readable by authenticated" on public.departments;
create policy "Departments readable by authenticated"
  on public.departments for select using (auth.uid() is not null);
drop policy if exists "Departments managed by super_admin" on public.departments;
create policy "Departments managed by super_admin"
  on public.departments for all
  using (public.current_user_role() = 'super_admin')
  with check (public.current_user_role() = 'super_admin');

-- Form Templates: readable by authenticated users; managed by super_admin
drop policy if exists "Form templates readable by authenticated" on public.form_templates;
create policy "Form templates readable by authenticated"
  on public.form_templates for select using (auth.uid() is not null);
drop policy if exists "Form templates managed by super_admin" on public.form_templates;
create policy "Form templates managed by super_admin"
  on public.form_templates for all
  using (public.current_user_role() = 'super_admin')
  with check (public.current_user_role() = 'super_admin');

-- Profiles: own profile or authorized government staff directory view
drop policy if exists "Profiles view own or staff" on public.profiles;
create policy "Profiles view own or staff"
  on public.profiles for select
  using (id = auth.uid() or public.is_gov_staff());
drop policy if exists "Profiles update own" on public.profiles;
create policy "Profiles update own"
  on public.profiles for update
  using (id = auth.uid() or public.current_user_role() = 'super_admin')
  with check (id = auth.uid() or public.current_user_role() = 'super_admin');

-- Staff Invitations: viewable/manageable by department heads and super admins
drop policy if exists "Staff invitations scoped" on public.staff_invitations;
create policy "Staff invitations scoped"
  on public.staff_invitations for all
  using (public.current_user_role() in ('department_head', 'super_admin'))
  with check (public.current_user_role() in ('department_head', 'super_admin'));

-- Grievances: citizens own records; officers see assigned/dept/jurisdiction; dept heads see dept; super_admin sees all
drop policy if exists "Grievances select scoped" on public.grievances;
create policy "Grievances select scoped"
  on public.grievances for select
  using (public.can_view_grievance(id));
drop policy if exists "Grievances insert citizen" on public.grievances;
create policy "Grievances insert citizen"
  on public.grievances for insert
  with check (citizen_id = auth.uid());
drop policy if exists "Grievances update scoped" on public.grievances;
create policy "Grievances update scoped"
  on public.grievances for update
  using (public.can_manage_grievance(id) or citizen_id = auth.uid())
  with check (
    public.current_user_role() = 'super_admin'
    or public.is_gov_staff()
    or citizen_id = auth.uid()
  );

-- Grievance documents & extractions
drop policy if exists "Grievance docs scoped" on public.grievance_documents;
create policy "Grievance docs scoped"
  on public.grievance_documents for select
  using (
    owner_id = auth.uid()
    or (grievance_id is not null and public.can_view_grievance(grievance_id))
  );
drop policy if exists "Grievance docs insert own" on public.grievance_documents;
create policy "Grievance docs insert own"
  on public.grievance_documents for insert
  with check (owner_id = auth.uid());
drop policy if exists "Grievance docs delete own" on public.grievance_documents;
create policy "Grievance docs delete own"
  on public.grievance_documents for delete
  using (owner_id = auth.uid());

drop policy if exists "Doc extractions scoped" on public.document_extractions;
create policy "Doc extractions scoped"
  on public.document_extractions for select
  using (owner_id = auth.uid() or public.is_gov_staff());
drop policy if exists "Doc extractions insert own" on public.document_extractions;
create policy "Doc extractions insert own"
  on public.document_extractions for insert
  with check (owner_id = auth.uid() or public.is_gov_staff());
drop policy if exists "Doc extractions update own" on public.document_extractions;
create policy "Doc extractions update own"
  on public.document_extractions for update
  using (owner_id = auth.uid());

-- AI Analyses
drop policy if exists "AI analyses scoped" on public.ai_analyses;
create policy "AI analyses scoped"
  on public.ai_analyses for select
  using (public.can_view_grievance(grievance_id));
drop policy if exists "AI analyses insert scoped" on public.ai_analyses;
create policy "AI analyses insert scoped"
  on public.ai_analyses for insert
  with check (public.can_view_grievance(grievance_id));

-- Assignments
drop policy if exists "Assignments scoped" on public.assignments;
create policy "Assignments scoped"
  on public.assignments for select
  using (public.can_view_grievance(grievance_id));
drop policy if exists "Assignments insert admin" on public.assignments;
create policy "Assignments insert admin"
  on public.assignments for insert
  with check (
    public.current_user_role() in ('department_head', 'super_admin')
    or public.can_manage_grievance(grievance_id)
  );

-- Case Updates
drop policy if exists "Case updates scoped" on public.case_updates;
create policy "Case updates scoped"
  on public.case_updates for select
  using (
    public.can_manage_grievance(grievance_id)
    or (
      is_public_to_citizen
      and exists (select 1 from public.grievances g where g.id = grievance_id and g.citizen_id = auth.uid())
    )
  );
drop policy if exists "Case updates insert staff" on public.case_updates;
drop policy if exists "Case updates insert scoped" on public.case_updates;
create policy "Case updates insert scoped"
  on public.case_updates for insert
  with check (
    (actor_id = auth.uid() or actor_id is null)
    and (
      public.can_manage_grievance(grievance_id)
      or exists (select 1 from public.grievances g where g.id = grievance_id and g.citizen_id = auth.uid())
    )
  );

-- Personal AI conversations, messages, transcripts, tasks, steps, forms, approvals, execution logs
drop policy if exists "Conversations own" on public.ai_conversations;
create policy "Conversations own" on public.ai_conversations for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Conv messages own" on public.conversation_messages;
create policy "Conv messages own" on public.conversation_messages for all
  using (exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = auth.uid()));

drop policy if exists "Voice transcripts own" on public.voice_transcripts;
create policy "Voice transcripts own" on public.voice_transcripts for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "AI tasks own" on public.ai_tasks;
create policy "AI tasks own" on public.ai_tasks for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Task steps own" on public.task_steps;
create policy "Task steps own" on public.task_steps for all
  using (exists (select 1 from public.ai_tasks t where t.id = task_id and t.user_id = auth.uid()))
  with check (exists (select 1 from public.ai_tasks t where t.id = task_id and t.user_id = auth.uid()));

drop policy if exists "Form submissions own" on public.form_submissions;
create policy "Form submissions own" on public.form_submissions for all
  using (user_id = auth.uid() or public.is_gov_staff())
  with check (user_id = auth.uid());

drop policy if exists "Action approvals own" on public.action_approvals;
create policy "Action approvals own" on public.action_approvals for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Action exec logs own" on public.action_execution_logs;
create policy "Action exec logs own" on public.action_execution_logs for select
  using (user_id = auth.uid() or public.current_user_role() = 'super_admin');
drop policy if exists "Action exec logs insert own" on public.action_execution_logs;
create policy "Action exec logs insert own" on public.action_execution_logs for insert
  with check (user_id = auth.uid());

-- Notifications: strictly owner-scoped
drop policy if exists "Notifications own select" on public.notifications;
create policy "Notifications own select" on public.notifications for select
  using (user_id = auth.uid());
drop policy if exists "Notifications own update" on public.notifications;
create policy "Notifications own update" on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Audit Logs: immutable log writable by authenticated actors; read by super_admin / department_head
drop policy if exists "Audit logs read admin" on public.audit_logs;
create policy "Audit logs read admin" on public.audit_logs for select
  using (public.current_user_role() in ('department_head', 'super_admin'));
drop policy if exists "Audit logs insert auth" on public.audit_logs;
create policy "Audit logs insert auth" on public.audit_logs for insert
  with check (actor_id = auth.uid());

-- Citizen Feedback: owner creates/updates; owner + authorized staff read
drop policy if exists "Feedback read scoped" on public.citizen_feedback;
create policy "Feedback read scoped" on public.citizen_feedback for select
  using (citizen_id = auth.uid() or public.can_view_grievance(grievance_id));
drop policy if exists "Feedback insert own" on public.citizen_feedback;
create policy "Feedback insert own" on public.citizen_feedback for insert
  with check (citizen_id = auth.uid());
drop policy if exists "Feedback update own" on public.citizen_feedback;
create policy "Feedback update own" on public.citizen_feedback for update
  using (citizen_id = auth.uid()) with check (citizen_id = auth.uid());

-- =====================================================================
-- 6. Private Storage Bucket ("app-files") & Scoped Access Policies
-- =====================================================================

do $$
begin
  insert into storage.buckets (id, name, public)
  values ('app-files', 'app-files', false)
  on conflict (id) do nothing;

  execute 'drop policy if exists "Citizens upload own files in app-files" on storage.objects';
  execute $p$
    create policy "Citizens upload own files in app-files"
      on storage.objects for insert
      with check (
        bucket_id = 'app-files'
        and auth.uid() is not null
        and (storage.foldername(name))[1] = auth.uid()::text
      )
  $p$;

  execute 'drop policy if exists "Owners and authorized staff read app-files" on storage.objects';
  execute $p$
    create policy "Owners and authorized staff read app-files"
      on storage.objects for select
      using (
        bucket_id = 'app-files'
        and auth.uid() is not null
        and (
          (storage.foldername(name))[1] = auth.uid()::text
          or exists (
            select 1 from public.grievance_documents gd
            where gd.storage_path = name
              and gd.grievance_id is not null
              and public.can_view_grievance(gd.grievance_id)
          )
        )
      )
  $p$;

  execute 'drop policy if exists "Owners delete own files in app-files" on storage.objects';
  execute $p$
    create policy "Owners delete own files in app-files"
      on storage.objects for delete
      using (
        bucket_id = 'app-files'
        and auth.uid() is not null
        and (storage.foldername(name))[1] = auth.uid()::text
      )
  $p$;
exception
  when insufficient_privilege or others then
    raise notice 'Skipped storage bucket/policy DDL (create private bucket "app-files" in Storage UI if needed): %', sqlerrm;
end $$;

-- =====================================================================
-- 7. Seed Initial Departments & Official Form Templates
-- =====================================================================

insert into public.departments (name, code, description, sla_hours) values
  ('Municipal Administration & Urban Development', 'MAUD', 'Civic infrastructure, roads, street lighting, and urban local services', 72),
  ('Water Resources & Sanitation', 'WRS', 'Drinking water supply, drainage maintenance, pipelines, and sanitation', 48),
  ('Energy & Electricity Distribution', 'ENERGY', 'Power outages, transformers, streetlights, and billing complaints', 24),
  ('Health, Medical & Family Welfare', 'HEALTH', 'Public hospitals, PHCs, maternal care, and emergency medical access', 48),
  ('School & Higher Education', 'EDU', 'Government schools, scholarships, fees, and academic grievances', 96),
  ('Agriculture & Farmers Welfare', 'AGRI', 'Crop loss, subsidies, seeds, fertilizers, and irrigation support', 72),
  ('Home & Public Safety', 'SAFETY', 'Citizen safety, policing coordination, and legal first-aid referrals', 24),
  ('Social Welfare & Government Schemes', 'WELFARE', 'Pensions, welfare schemes, ration cards, and financial assistance', 96),
  ('Legal Aid & Civil Services', 'LEGAL', 'Free legal aid guidance, tenant/consumer disputes, and documentation support', 72),
  ('General Grievance Cell', 'GEN', 'Cross-department public grievances and uncategorized citizen issues', 72)
on conflict (code) do nothing;

insert into public.form_templates (code, title, category, department_name, description, eligibility_notes, required_documents, official_portal_url, api_connected, fields_schema) values
  (
    'AP-PUBLIC-GRIEVANCE-2026',
    'Official Public Grievance Representation',
    'Public Infrastructure',
    'Municipal Administration & Urban Development',
    'Formal citizen representation for road, drainage, water, electricity, or civic service complaints. Can be filed directly into the connected PrajaSetu Government Portal.',
    'Open to all Andhra Pradesh residents reporting public service disruptions or infrastructure defects.',
    '["Photograph of the issue (recommended)", "Location details / Landmark"]'::jsonb,
    'https://meekosam.ap.gov.in/',
    true,
    '[
      {"key": "citizenName", "label": "Citizen Full Name", "type": "text", "required": true},
      {"key": "category", "label": "Grievance Category", "type": "select", "required": true, "options": ["Legal Assistance", "Healthcare", "Education", "Agriculture", "Public Infrastructure", "Water and Sanitation", "Electricity", "Government Schemes", "Public Safety", "Other Public Grievances"]},
      {"key": "issueTitle", "label": "Brief Issue Title", "type": "text", "required": true},
      {"key": "district", "label": "District", "type": "text", "required": true},
      {"key": "wardOrLocality", "label": "Ward / Locality / Landmark", "type": "text", "required": true},
      {"key": "durationOfIssue", "label": "Since When Is This Happening?", "type": "text", "required": false, "placeholder": "e.g., Past 10 days"},
      {"key": "detailedDescription", "label": "Detailed Problem Description", "type": "textarea", "required": true}
    ]'::jsonb
  ),
  (
    'AP-WATER-SANITATION-2026',
    'Water Supply & Drainage Service Request',
    'Water and Sanitation',
    'Water Resources & Sanitation',
    'Targeted service request for pipeline leaks, contaminated drinking water, overflowing drains, or missed sanitation pickup.',
    'Open to affected residents, RWAs, and ward citizens.',
    '["Photo of leak/drainage issue", "Exact street/landmark reference"]'::jsonb,
    'https://meekosam.ap.gov.in/',
    true,
    '[
      {"key": "citizenName", "label": "Citizen Full Name", "type": "text", "required": true},
      {"key": "issueType", "label": "Issue Type", "type": "select", "required": true, "options": ["No Water Supply", "Contaminated Water", "Pipeline Leakage", "Drainage Overflow", "Garbage / Sanitation Delay"]},
      {"key": "district", "label": "District", "type": "text", "required": true},
      {"key": "wardOrLocality", "label": "Ward / Street / Landmark", "type": "text", "required": true},
      {"key": "affectedHouseholds", "label": "Estimated Affected Households", "type": "number", "required": false},
      {"key": "detailedDescription", "label": "Problem Details & Health Risk", "type": "textarea", "required": true}
    ]'::jsonb
  ),
  (
    'AP-WELFARE-SCHEME-2026',
    'Government Welfare Scheme Assistance Application',
    'Government Schemes',
    'Social Welfare & Government Schemes',
    'Guided application draft for Andhra Pradesh household welfare, pension, or financial assistance schemes.',
    'Eligibility varies by specific scheme (residency in Andhra Pradesh, household income ceiling, and category criteria). Confirm final criteria on the official scheme portal before filing.',
    '["Identity Proof (Aadhaar / Voter ID)", "Address Proof / Ration Card", "Income Certificate", "Bank Passbook Copy"]'::jsonb,
    'https://gramawardsachivalayam.ap.gov.in/',
    false,
    '[
      {"key": "applicantName", "label": "Applicant Full Name", "type": "text", "required": true},
      {"key": "schemeName", "label": "Scheme / Assistance Requested", "type": "text", "required": true},
      {"key": "phone", "label": "Mobile Number", "type": "text", "required": true},
      {"key": "district", "label": "District", "type": "text", "required": true},
      {"key": "constituencyOrMandal", "label": "Constituency / Mandal / Ward", "type": "text", "required": true},
      {"key": "householdIncome", "label": "Approx. Annual Household Income (INR)", "type": "number", "required": true},
      {"key": "familyMembers", "label": "Number of Family Members", "type": "number", "required": false},
      {"key": "reasonForAssistance", "label": "Summary of Request / Need", "type": "textarea", "required": true}
    ]'::jsonb
  ),
  (
    'AP-LEGAL-AID-DRAFT-2026',
    'Free Legal Aid Request & Notice Draft',
    'Legal Assistance',
    'Legal Aid & Civil Services',
    'Prepares a structured legal aid request package for District Legal Services Authority (DLSA) or a civil notice draft.',
    'AI guidance is informational only and not a substitute for an advocate. Free legal aid eligibility is verified by DLSA / APSLSA.',
    '["Identity Proof", "Agreement / Receipts / Evidence Copy", "Income Proof (if applicable)"]'::jsonb,
    'https://nalsa.gov.in/',
    false,
    '[
      {"key": "applicantName", "label": "Applicant Name", "type": "text", "required": true},
      {"key": "disputeType", "label": "Type of Dispute / Legal Matter", "type": "text", "required": true},
      {"key": "opposingParty", "label": "Opposing Party Name (if known)", "type": "text", "required": false},
      {"key": "incidentDate", "label": "Key Incident / Agreement Date", "type": "date", "required": false},
      {"key": "amountInvolved", "label": "Amount Involved (INR, if applicable)", "type": "number", "required": false},
      {"key": "summaryOfFacts", "label": "Chronological Summary of Facts", "type": "textarea", "required": true}
    ]'::jsonb
  ),
  (
    'AP-EDUCATION-SCHOLARSHIP-2026',
    'Education Scholarship / Fee Assistance Inquiry',
    'Education',
    'School & Higher Education',
    'Prepares a structured inquiry or grievance draft for delayed scholarship disbursements, fee reimbursement, or school facility concerns.',
    'Official disbursement timelines and eligibility require verification on the state education portal.',
    '["Student ID / Bonafide Certificate", "Income Certificate", "Fee Receipt or Application ID"]'::jsonb,
    'https://jnanabhumi.ap.gov.in/',
    false,
    '[
      {"key": "studentOrParentName", "label": "Student / Parent Name", "type": "text", "required": true},
      {"key": "institutionName", "label": "School / College Name", "type": "text", "required": true},
      {"key": "courseOrClass", "label": "Class / Course / Year", "type": "text", "required": true},
      {"key": "district", "label": "District", "type": "text", "required": true},
      {"key": "applicationRef", "label": "Existing Application Ref (if any)", "type": "text", "required": false},
      {"key": "issueSummary", "label": "Details of Concern", "type": "textarea", "required": true}
    ]'::jsonb
  )
on conflict (code) do nothing;

-- =====================================================================
-- 8. Enable Supabase Realtime on Live Grievance Tables
-- =====================================================================

do $$
declare
  v_table text;
  v_tables text[] := array[
    'grievances',
    'case_updates',
    'notifications',
    'assignments',
    'ai_analyses',
    'citizen_feedback',
    'departments',
    'grievance_documents',
    'profiles'
  ];
begin
  foreach v_table in array v_tables loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    exception
      when duplicate_object then null;
      when undefined_object then null;
      when insufficient_privilege then null;
      when others then null;
    end;
  end loop;
end $$;

-- Ensure authenticated role has table/RPC access (strictly enforced by RLS)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.ensure_my_profile() to authenticated;
grant execute on function public.has_any_super_admin() to authenticated;
grant execute on function public.claim_initial_super_admin() to authenticated;
grant execute on function public.authorize_gov_staff(text, text, text, uuid, text, text) to authenticated;
grant execute on function public.generate_next_grievance_id() to authenticated;
grant execute on function public.can_view_grievance(text) to authenticated;
grant execute on function public.can_manage_grievance(text) to authenticated;

-- Refresh PostgREST schema cache so the app picks up all tables immediately
notify pgrst, 'reload schema';
