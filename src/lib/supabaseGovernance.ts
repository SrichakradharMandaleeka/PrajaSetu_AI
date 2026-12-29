import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../supabaseClient.js';
import { apiFetch } from '../utils/api';
import { fileToDataUrl } from '../utils/casePdf';
import { getSignedFileUrl, STORAGE_BUCKET, uploadFileToStorage } from './supabaseStorage';
import type {
  AuditLogDTO,
  CaseUpdateDTO,
  EntityId,
  FormFieldSchema,
  FormTemplateDTO,
  GovAnalyticsDTO,
  GovDepartment,
  GovNotificationDTO,
  GrievanceAnalysisDTO,
  GrievanceDocDTO,
  GrievanceDTO,
  GrievanceWorkflowStatus,
  LanguageMode,
  PlatformProfile,
  PriorityLevel,
  UnifiedRole,
} from '../types';

export class SchemaSetupError extends Error {
  constructor(
    message = 'Supabase governance tables have not been created yet. Run supabase/schema.sql in your Supabase SQL Editor.'
  ) {
    super(message);
    this.name = 'SchemaSetupError';
  }
}

export function isMissingSchemaError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof SchemaSetupError) return true;
  if (typeof err === 'object') {
    const code = String((err as { code?: unknown }).code ?? '');
    const message = String((err as { message?: unknown }).message ?? '');
    if (
      code === 'PGRST205' ||
      code === 'PGRST202' ||
      code === '42P01' ||
      code === '42883' ||
      message.includes('schema cache') ||
      message.includes('does not exist')
    ) {
      return true;
    }
  }
  return false;
}

function throwIfSchemaOrError(err: unknown, fallbackMsg: string): never {
  if (isMissingSchemaError(err)) {
    throw new SchemaSetupError();
  }
  if (err && typeof err === 'object' && 'message' in err) {
    throw new Error(String((err as { message: unknown }).message) || fallbackMsg);
  }
  throw new Error(fallbackMsg);
}

const CATEGORY_DEPT_CODE_MAP: Record<string, string> = {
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

const AP_DISTRICT_COORDS: Record<string, { lat: number; lng: number }> = {
  Srikakulam: { lat: 18.2949, lng: 83.8938 },
  Vizianagaram: { lat: 18.1067, lng: 83.3956 },
  Parvathipuram: { lat: 18.7803, lng: 83.4267 },
  'Alluri Sitharama Raju': { lat: 18.0833, lng: 82.6667 },
  Visakhapatnam: { lat: 17.6868, lng: 83.2185 },
  Anakapalli: { lat: 17.6913, lng: 83.0039 },
  Kakinada: { lat: 16.9891, lng: 82.2475 },
  'East Godavari': { lat: 17.0005, lng: 81.804 },
  Konaseema: { lat: 16.5787, lng: 82.0061 },
  Eluru: { lat: 16.7107, lng: 81.0952 },
  'West Godavari': { lat: 16.5449, lng: 81.5212 },
  NTR: { lat: 16.5062, lng: 80.648 },
  Krishna: { lat: 16.1875, lng: 81.1389 },
  Palnadu: { lat: 16.2356, lng: 80.0499 },
  Guntur: { lat: 16.3067, lng: 80.4365 },
  Bapatla: { lat: 15.9044, lng: 80.4675 },
  Prakasam: { lat: 15.5057, lng: 80.0499 },
  Nellore: { lat: 14.4426, lng: 79.9865 },
  Tirupati: { lat: 13.6288, lng: 79.4192 },
  Chittoor: { lat: 13.2172, lng: 79.1003 },
  Annamayya: { lat: 14.0596, lng: 78.7518 },
  Kadapa: { lat: 14.4673, lng: 78.8242 },
  Nandyal: { lat: 15.4777, lng: 78.4836 },
  Kurnool: { lat: 15.8281, lng: 78.0373 },
  Anantapur: { lat: 14.6819, lng: 77.6006 },
  'Sri Sathya Sai': { lat: 14.1652, lng: 77.8091 },
};

function lookupDistrictCoords(district?: string | null): { lat: number; lng: number } | null {
  if (!district) return null;
  const lower = district.trim().toLowerCase();
  for (const [key, coords] of Object.entries(AP_DISTRICT_COORDS)) {
    if (lower === key.toLowerCase() || lower.includes(key.toLowerCase())) {
      return coords;
    }
  }
  return null;
}

/* ==================== Mappers ==================== */
function mapProfileRow(
  row: Record<string, unknown>,
  deptNameMap?: Map<string, string>
): PlatformProfile {
  const deptId = row.department_id ? String(row.department_id) : null;
  const email = String(row.email ?? '');
  return {
    id: String(row.id),
    uid: String(row.id),
    email,
    fullName: String(row.full_name ?? '').trim() || email.split('@')[0] || 'Citizen',
    phone: row.phone ? String(row.phone) : null,
    role: (String(row.role ?? 'citizen') as UnifiedRole) || 'citizen',
    departmentId: deptId,
    departmentName: deptId && deptNameMap ? deptNameMap.get(deptId) ?? null : null,
    district: row.district ? String(row.district) : null,
    constituency: row.constituency ? String(row.constituency) : null,
    jurisdiction: row.jurisdiction ? String(row.jurisdiction) : null,
    preferredLanguage: (String(row.preferred_language ?? 'english') as LanguageMode) || 'english',
    isActive: row.is_active !== false,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function mapDepartmentRow(row: Record<string, unknown>): GovDepartment {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    code: String(row.code ?? ''),
    description: String(row.description ?? ''),
    headProfileId: row.head_user_id ? String(row.head_user_id) : null,
    jurisdictionDistrict: row.jurisdiction_district ? String(row.jurisdiction_district) : null,
    slaHours: Number(row.sla_hours ?? 72),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function mapAnalysisRow(row: Record<string, unknown>): GrievanceAnalysisDTO {
  return {
    id: String(row.id),
    grievanceId: String(row.grievance_id),
    detectedLanguage: (String(row.detected_language ?? 'english') as LanguageMode) || 'english',
    problemSummary: String(row.problem_summary ?? ''),
    recommendedCategory: String(row.recommended_category ?? ''),
    recommendedSubcategory: row.recommended_subcategory ? String(row.recommended_subcategory) : null,
    recommendedDepartmentName: row.recommended_department_name
      ? String(row.recommended_department_name)
      : null,
    recommendedPriority: (String(row.recommended_priority ?? 'Normal') as PriorityLevel) || 'Normal',
    confidence: String(row.confidence ?? 'medium'),
    confidenceExplanation: String(row.confidence_explanation ?? ''),
    relevantAuthority: String(row.relevant_authority ?? ''),
    applicableProcedures: Array.isArray(row.applicable_procedures)
      ? (row.applicable_procedures as string[])
      : [],
    legalOrPolicyNotes: String(row.legal_or_policy_notes ?? ''),
    requiredDocuments: Array.isArray(row.required_documents)
      ? (row.required_documents as string[])
      : [],
    missingQuestions: Array.isArray(row.missing_questions)
      ? (row.missing_questions as GrievanceAnalysisDTO['missingQuestions'])
      : [],
    solutionSteps: Array.isArray(row.solution_steps)
      ? (row.solution_steps as GrievanceAnalysisDTO['solutionSteps'])
      : [],
    englishDraft: String(row.english_draft ?? ''),
    teluguDraft: String(row.telugu_draft ?? ''),
    officialResponseDraft: String(row.official_response_draft ?? ''),
    suggestedAdminActions: Array.isArray(row.suggested_admin_actions)
      ? (row.suggested_admin_actions as string[])
      : [],
    duplicateGrievanceIds: Array.isArray(row.duplicate_grievance_ids)
      ? (row.duplicate_grievance_ids as string[])
      : [],
    needsProfessionalAdvice: Boolean(row.needs_professional_advice),
    professionalAdviceReason: row.professional_advice_reason
      ? String(row.professional_advice_reason)
      : null,
    groundedSources: Array.isArray(row.grounded_sources)
      ? (row.grounded_sources as Array<{ title: string; url: string }>)
      : [],
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function mapCaseUpdateRow(row: Record<string, unknown>): CaseUpdateDTO {
  return {
    id: String(row.id),
    grievanceId: String(row.grievance_id),
    actorRole: String(row.actor_role ?? 'system'),
    actorName: String(row.actor_name ?? 'System'),
    previousStatus: row.previous_status ? String(row.previous_status) : null,
    status: String(row.status ?? 'Submitted'),
    officialRemarks: String(row.official_remarks ?? ''),
    isPublicToCitizen: row.is_public_to_citizen !== false,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

/* ==================== Auth & Profile ==================== */
export async function ensureMyProfile(): Promise<{
  profile: PlatformProfile;
  superAdminClaimAvailable: boolean;
}> {
  const { data: profData, error: profErr } = await supabase.rpc('ensure_my_profile');
  if (profErr) {
    throwIfSchemaOrError(profErr, 'Could not load your user profile.');
  }
  const raw = Array.isArray(profData) ? profData[0] : profData;
  if (!raw) throw new Error('User profile could not be created.');

  const { data: superAdminRes, error: saErr } = await supabase.rpc('has_any_super_admin');
  if (saErr && isMissingSchemaError(saErr)) {
    throw new SchemaSetupError();
  }

  let deptNameMap = new Map<string, string>();
  try {
    const depts = await listDepartments();
    deptNameMap = new Map(depts.map((d) => [String(d.id), d.name]));
  } catch {
    // Non-fatal
  }

  return {
    profile: mapProfileRow(raw as Record<string, unknown>, deptNameMap),
    superAdminClaimAvailable: !Boolean(superAdminRes),
  };
}

export async function claimInitialSuperAdmin(): Promise<PlatformProfile> {
  const { data, error } = await supabase.rpc('claim_initial_super_admin');
  if (error) {
    throwIfSchemaOrError(error, 'Could not complete initial Super Admin setup.');
  }
  const raw = Array.isArray(data) ? data[0] : data;
  if (!raw) throw new Error('Could not promote account to Super Admin.');
  return mapProfileRow(raw as Record<string, unknown>);
}

export async function updateMyProfile(params: {
  userId: string;
  fullName?: string;
  phone?: string;
  district?: string;
  constituency?: string;
  preferredLanguage?: LanguageMode;
}): Promise<PlatformProfile> {
  const updates: Record<string, unknown> = {};
  if (params.fullName !== undefined) updates.full_name = params.fullName.trim();
  if (params.phone !== undefined) updates.phone = params.phone.trim() || null;
  if (params.district !== undefined) updates.district = params.district.trim() || null;
  if (params.constituency !== undefined) updates.constituency = params.constituency.trim() || null;
  if (params.preferredLanguage !== undefined) updates.preferred_language = params.preferredLanguage;

  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', params.userId)
    .select('*')
    .single();
  if (error) throwIfSchemaOrError(error, 'Could not save profile settings.');
  return mapProfileRow(data as Record<string, unknown>);
}

/* ==================== Departments, Templates & Staff ==================== */
export async function listDepartments(): Promise<GovDepartment[]> {
  const { data, error } = await supabase
    .from('departments')
    .select('*')
    .order('name', { ascending: true });
  if (error) throwIfSchemaOrError(error, 'Could not load departments.');
  return ((data ?? []) as Array<Record<string, unknown>>).map(mapDepartmentRow);
}

export async function createDepartment(params: {
  name: string;
  code: string;
  description?: string;
  slaHours?: number;
  actor: PlatformProfile;
}): Promise<GovDepartment> {
  const cleanCode = params.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const { data, error } = await supabase
    .from('departments')
    .insert({
      name: params.name.trim(),
      code: cleanCode,
      description: params.description?.trim() ?? '',
      sla_hours: params.slaHours ?? 72,
    })
    .select('*')
    .single();
  if (error) throwIfSchemaOrError(error, 'Could not create department.');
  const dept = mapDepartmentRow(data as Record<string, unknown>);

  await supabase.from('audit_logs').insert({
    actor_id: String(params.actor.id),
    actor_name: params.actor.fullName,
    actor_role: params.actor.role,
    entity_type: 'department',
    entity_id: String(dept.id),
    action: `Created department "${dept.name}" (${dept.code})`,
    details: {},
  });

  return dept;
}

export async function listFormTemplates(): Promise<FormTemplateDTO[]> {
  const { data, error } = await supabase
    .from('form_templates')
    .select('*')
    .order('title', { ascending: true });
  if (error) throwIfSchemaOrError(error, 'Could not load form templates.');
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    code: String(row.code),
    title: String(row.title),
    category: String(row.category),
    departmentName: String(row.department_name),
    description: String(row.description ?? ''),
    eligibilityNotes: String(row.eligibility_notes ?? ''),
    requiredDocuments: Array.isArray(row.required_documents)
      ? (row.required_documents as string[])
      : [],
    officialPortalUrl: row.official_portal_url ? String(row.official_portal_url) : null,
    apiConnected: Boolean(row.api_connected),
    fieldsSchema: Array.isArray(row.fields_schema)
      ? (row.fields_schema as FormFieldSchema[])
      : [],
  }));
}

export async function listStaffDirectory(): Promise<PlatformProfile[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .in('role', ['super_admin', 'department_head', 'government_officer'])
    .eq('is_active', true)
    .order('full_name', { ascending: true });
  if (error) throwIfSchemaOrError(error, 'Could not load staff directory.');

  const depts = await listDepartments();
  const deptNameMap = new Map(depts.map((d) => [String(d.id), d.name]));
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => mapProfileRow(r, deptNameMap));
}

export async function authorizeGovStaff(params: {
  email: string;
  fullName: string;
  role: 'government_officer' | 'department_head' | 'super_admin';
  departmentId: string | null;
  district?: string;
  jurisdiction?: string;
}): Promise<{ status: string }> {
  const { data, error } = await supabase.rpc('authorize_gov_staff', {
    p_email: params.email.trim().toLowerCase(),
    p_full_name: params.fullName.trim(),
    p_role: params.role,
    p_department_id: params.departmentId || null,
    p_district: params.district?.trim() || null,
    p_jurisdiction: params.jurisdiction?.trim() || null,
  });
  if (error) throwIfSchemaOrError(error, 'Could not authorize government staff role.');
  return (data as { status: string }) ?? { status: 'saved' };
}

/* ==================== Grievances CRUD & Enrichment ==================== */
export async function listGrievances(viewerProfile?: PlatformProfile | null): Promise<GrievanceDTO[]> {
  const { data, error } = await supabase
    .from('grievances')
    .select('*')
    .order('updated_at', { ascending: false });
  if (error) throwIfSchemaOrError(error, 'Could not load grievances.');

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  if (rows.length === 0) return [];

  const [deptsRes, profilesRes] = await Promise.all([
    supabase.from('departments').select('id, name'),
    viewerProfile && viewerProfile.role !== 'citizen'
      ? supabase.from('profiles').select('id, full_name, email, phone')
      : Promise.resolve({ data: [], error: null }),
  ]);

  const deptMap = new Map<string, string>(
    ((deptsRes.data ?? []) as Array<{ id: string; name: string }>).map((d) => [d.id, d.name])
  );
  const profileMap = new Map<string, { full_name: string; email: string; phone: string | null }>(
    ((profilesRes.data ?? []) as Array<{ id: string; full_name: string; email: string; phone: string | null }>).map(
      (p) => [p.id, p]
    )
  );

  const now = Date.now();
  return rows.map((row) => {
    const citizenId = String(row.citizen_id);
    const deptId = row.department_id ? String(row.department_id) : null;
    const officerId = row.assigned_officer_id ? String(row.assigned_officer_id) : null;
    const citizenInfo =
      profileMap.get(citizenId) ??
      (viewerProfile && String(viewerProfile.id) === citizenId
        ? {
            full_name: viewerProfile.fullName,
            email: viewerProfile.email,
            phone: viewerProfile.phone,
          }
        : undefined);
    const officerInfo = officerId ? profileMap.get(officerId) : undefined;
    const slaDue = row.sla_due_at ? String(row.sla_due_at) : null;
    const status = String(row.status) as GrievanceWorkflowStatus;

    return {
      id: String(row.id),
      citizenProfileId: citizenId,
      citizenName: citizenInfo?.full_name?.trim() || citizenInfo?.email?.split('@')[0] || 'Citizen',
      citizenEmail: citizenInfo?.email ?? '',
      citizenPhone: citizenInfo?.phone ?? null,
      departmentId: deptId,
      departmentName: deptId ? deptMap.get(deptId) ?? null : null,
      assignedOfficerId: officerId,
      assignedOfficerName: officerInfo?.full_name?.trim() || officerInfo?.email || null,
      title: String(row.title),
      description: String(row.description),
      category: String(row.category),
      subcategory: row.subcategory ? String(row.subcategory) : null,
      district: row.district ? String(row.district) : null,
      constituency: row.constituency ? String(row.constituency) : null,
      ward: row.ward ? String(row.ward) : null,
      locality: row.locality ? String(row.locality) : null,
      latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
      longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
      priority: (String(row.priority ?? 'Normal') as PriorityLevel) || 'Normal',
      priorityReason: row.priority_reason ? String(row.priority_reason) : null,
      status,
      rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
      inputMode: (String(row.input_mode ?? 'text') as 'text' | 'voice') || 'text',
      language: (String(row.language ?? 'english') as LanguageMode) || 'english',
      aiSummary: row.ai_summary ? String(row.ai_summary) : null,
      slaDueAt: slaDue,
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      isOverdue: Boolean(
        slaDue && status !== 'Resolved' && status !== 'Rejected' && new Date(slaDue).getTime() < now
      ),
    };
  });
}

export async function getGrievanceDetail(
  grievanceId: string,
  viewerProfile?: PlatformProfile | null
): Promise<GrievanceDTO> {
  const { data: row, error } = await supabase
    .from('grievances')
    .select('*')
    .eq('id', grievanceId)
    .maybeSingle();

  if (error) throwIfSchemaOrError(error, 'Could not load grievance details.');
  if (!row) throw new Error('Grievance not found or access denied.');

  const citizenId = String(row.citizen_id);
  const deptId = row.department_id ? String(row.department_id) : null;
  const officerId = row.assigned_officer_id ? String(row.assigned_officer_id) : null;

  const [deptRes, citizenRes, officerRes, docsRes, analysesRes, updatesRes, feedbackRes] =
    await Promise.all([
      deptId ? supabase.from('departments').select('id, name').eq('id', deptId).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from('profiles').select('id, full_name, email, phone').eq('id', citizenId).maybeSingle(),
      officerId
        ? supabase.from('profiles').select('id, full_name, email').eq('id', officerId).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from('grievance_documents')
        .select('*')
        .eq('grievance_id', grievanceId)
        .order('created_at', { ascending: false }),
      supabase
        .from('ai_analyses')
        .select('*')
        .eq('grievance_id', grievanceId)
        .order('created_at', { ascending: false })
        .limit(1),
      supabase
        .from('case_updates')
        .select('*')
        .eq('grievance_id', grievanceId)
        .order('created_at', { ascending: false }),
      supabase
        .from('citizen_feedback')
        .select('*')
        .eq('grievance_id', grievanceId)
        .maybeSingle(),
    ]);

  const docRows = (docsRes.data ?? []) as Array<Record<string, unknown>>;
  const docIds = docRows.map((d) => String(d.id));
  const { data: extRows } = docIds.length
    ? await supabase.from('document_extractions').select('*').in('document_id', docIds)
    : { data: [] };
  const extByDoc = new Map(
    ((extRows ?? []) as Array<Record<string, unknown>>).map((e) => [String(e.document_id), e])
  );

  const documents: GrievanceDocDTO[] = await Promise.all(
    docRows.map(async (d) => {
      const storagePath = d.storage_path ? String(d.storage_path) : null;
      const signedUrl = storagePath ? await getSignedFileUrl(storagePath) : null;
      const ext = extByDoc.get(String(d.id));
      return {
        id: String(d.id),
        grievanceId: d.grievance_id ? String(d.grievance_id) : null,
        originalName: String(d.original_name),
        storagePath,
        signedUrl,
        mimeType: String(d.mime_type),
        sizeBytes: Number(d.size_bytes ?? 0),
        documentType: String(d.document_type ?? 'supporting_evidence'),
        uploadedAt: String(d.created_at),
        extraction: ext
          ? {
              id: String(ext.id),
              detectedDocumentType: String(ext.detected_document_type),
              summary: String(ext.summary),
              extractedFields: (ext.extracted_fields as Record<string, string>) ?? {},
              extractedFacts: Array.isArray(ext.extracted_facts)
                ? (ext.extracted_facts as string[])
                : [],
              missingFields: Array.isArray(ext.missing_fields)
                ? (ext.missing_fields as string[])
                : [],
              inconsistencies: Array.isArray(ext.inconsistencies)
                ? (ext.inconsistencies as string[])
                : [],
              confirmedByCitizen: Boolean(ext.confirmed_by_citizen),
            }
          : null,
      };
    })
  );

  const citizenRow = citizenRes.data as { full_name?: string; email?: string; phone?: string } | null;
  const officerRow = officerRes.data as { full_name?: string; email?: string } | null;
  const deptRow = deptRes.data as { name?: string } | null;
  const analysisRow = analysesRes.data?.[0] as Record<string, unknown> | undefined;
  const fbRow = feedbackRes.data as Record<string, unknown> | undefined;
  const slaDue = row.sla_due_at ? String(row.sla_due_at) : null;
  const status = String(row.status) as GrievanceWorkflowStatus;

  return {
    id: String(row.id),
    citizenProfileId: citizenId,
    citizenName:
      citizenRow?.full_name?.trim() ||
      viewerProfile?.fullName ||
      citizenRow?.email?.split('@')[0] ||
      'Citizen',
    citizenEmail: citizenRow?.email ?? (viewerProfile && String(viewerProfile.id) === citizenId ? viewerProfile.email : ''),
    citizenPhone: citizenRow?.phone ?? (viewerProfile && String(viewerProfile.id) === citizenId ? viewerProfile.phone : null),
    departmentId: deptId,
    departmentName: deptRow?.name ?? null,
    assignedOfficerId: officerId,
    assignedOfficerName: officerRow?.full_name?.trim() || officerRow?.email || null,
    title: String(row.title),
    description: String(row.description),
    category: String(row.category),
    subcategory: row.subcategory ? String(row.subcategory) : null,
    district: row.district ? String(row.district) : null,
    constituency: row.constituency ? String(row.constituency) : null,
    ward: row.ward ? String(row.ward) : null,
    locality: row.locality ? String(row.locality) : null,
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    priority: (String(row.priority ?? 'Normal') as PriorityLevel) || 'Normal',
    priorityReason: row.priority_reason ? String(row.priority_reason) : null,
    status,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    inputMode: (String(row.input_mode ?? 'text') as 'text' | 'voice') || 'text',
    language: (String(row.language ?? 'english') as LanguageMode) || 'english',
    aiSummary: row.ai_summary ? String(row.ai_summary) : null,
    slaDueAt: slaDue,
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    isOverdue: Boolean(
      slaDue && status !== 'Resolved' && status !== 'Rejected' && new Date(slaDue).getTime() < Date.now()
    ),
    documents,
    analysis: analysisRow ? mapAnalysisRow(analysisRow) : null,
    updates: ((updatesRes.data ?? []) as Array<Record<string, unknown>>).map(mapCaseUpdateRow),
    feedback: fbRow
      ? {
          id: String(fbRow.id),
          rating: Number(fbRow.rating),
          comment: fbRow.comment ? String(fbRow.comment) : null,
          resolvedSatisfactorily: Boolean(fbRow.resolved_satisfactorily),
          createdAt: String(fbRow.created_at),
        }
      : null,
  };
}

export interface CreateGrievanceInput {
  profile: PlatformProfile;
  title: string;
  description: string;
  category: string;
  subcategory?: string;
  district?: string;
  constituency?: string;
  ward?: string;
  locality?: string;
  language: LanguageMode;
  inputMode: 'text' | 'voice';
  attachments?: Array<{
    name: string;
    dataUrl: string;
    storagePath?: string;
    mimeType?: string;
    sizeBytes?: number;
    documentType?: string;
  }>;
}

export async function createGrievance(input: CreateGrievanceInput): Promise<GrievanceDTO> {
  const depts = await listDepartments();
  const code = CATEGORY_DEPT_CODE_MAP[input.category] ?? 'GEN';
  const matchedDept = depts.find((d) => d.code === code) ?? depts[0] ?? null;

  const { data: generatedId, error: idErr } = await supabase.rpc('generate_next_grievance_id');
  if (idErr) throwIfSchemaOrError(idErr, 'Could not generate grievance ID.');

  const id =
    typeof generatedId === 'string' && generatedId
      ? generatedId
      : `AP-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;

  const coords = lookupDistrictCoords(input.district);
  const slaDueAt = new Date(
    Date.now() + (matchedDept?.slaHours ?? 72) * 60 * 60 * 1000
  ).toISOString();

  const { data: created, error: insertErr } = await supabase
    .from('grievances')
    .insert({
      id,
      citizen_id: String(input.profile.id),
      department_id: matchedDept ? String(matchedDept.id) : null,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      subcategory: input.subcategory?.trim() || null,
      district: input.district?.trim() || null,
      constituency: input.constituency?.trim() || null,
      ward: input.ward?.trim() || null,
      locality: input.locality?.trim() || null,
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
      priority: 'Normal',
      status: 'Submitted',
      input_mode: input.inputMode,
      language: input.language,
      sla_due_at: slaDueAt,
    })
    .select('*')
    .single();

  if (insertErr) throwIfSchemaOrError(insertErr, 'Could not submit grievance.');

  for (const att of input.attachments ?? []) {
    if (!att.storagePath) continue;
    const { data: docRow, error: docErr } = await supabase
      .from('grievance_documents')
      .insert({
        grievance_id: id,
        owner_id: String(input.profile.id),
        original_name: att.name.slice(0, 140),
        storage_path: att.storagePath,
        mime_type: att.mimeType || 'application/octet-stream',
        size_bytes: att.sizeBytes ?? 0,
        document_type: att.documentType || 'supporting_evidence',
      })
      .select('id')
      .single();

    if (!docErr && docRow && att.dataUrl) {
      void apiFetch('/api/documents/extract', {
        method: 'POST',
        body: JSON.stringify({
          name: att.name,
          dataUrl: att.dataUrl,
          documentType: att.documentType || 'supporting_evidence',
          documentId: String(docRow.id),
          contextHint: `${input.category}: ${input.title}`,
        }),
      }).catch(() => undefined);
    }
  }

  await supabase.from('case_updates').insert({
    grievance_id: id,
    actor_id: String(input.profile.id),
    actor_role: input.profile.role,
    actor_name: input.profile.fullName,
    status: 'Submitted',
    official_remarks: 'Grievance submitted by citizen and logged in PrajaSetu AI.',
    is_public_to_citizen: true,
  });

  await supabase.from('audit_logs').insert({
    actor_id: String(input.profile.id),
    actor_name: input.profile.fullName,
    actor_role: input.profile.role,
    entity_type: 'grievance',
    entity_id: id,
    action: `Submitted grievance (${input.category})`,
    details: { district: input.district ?? null },
  });

  // Trigger Gemini AI triage, summary, department verification, and bilingual drafts asynchronously
  void apiFetch(`/api/grievances/${encodeURIComponent(id)}/analyze`, {
    method: 'POST',
  }).catch((err) => {
    console.warn('[createGrievance] Background AI analysis skipped:', err);
  });

  return getGrievanceDetail(String((created as { id: string }).id), input.profile);
}

export async function attachGrievanceDocument(params: {
  grievanceId: string;
  file: File;
  actor: PlatformProfile;
  documentType?: string;
}): Promise<void> {
  const uploaded = await uploadFileToStorage({
    featureName: 'grievance-documents',
    itemId: params.grievanceId,
    file: params.file,
    recordInTable: false,
  });
  if (!uploaded) throw new Error('You must be signed in to upload documents.');

  const { data: docRow, error: docErr } = await supabase
    .from('grievance_documents')
    .insert({
      grievance_id: params.grievanceId,
      owner_id: String(params.actor.id),
      original_name: params.file.name.slice(0, 140),
      storage_path: uploaded.path,
      mime_type: params.file.type || 'application/octet-stream',
      size_bytes: params.file.size,
      document_type: params.documentType || 'supporting_evidence',
    })
    .select('id')
    .single();

  if (docErr) throwIfSchemaOrError(docErr, 'Could not record document.');

  try {
    const dataUrl = await fileToDataUrl(params.file);
    await apiFetch('/api/documents/extract', {
      method: 'POST',
      body: JSON.stringify({
        name: params.file.name,
        dataUrl,
        documentType: params.documentType || 'supporting_evidence',
        documentId: String((docRow as { id: string }).id),
      }),
    });
  } catch {
    // AI extraction is non-blocking if AI service is unavailable
  }
}

export async function deleteGrievanceDocument(docId: EntityId, storagePath?: string | null): Promise<void> {
  if (storagePath) {
    await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]).catch(() => undefined);
  }
  const { error } = await supabase.from('grievance_documents').delete().eq('id', String(docId));
  if (error) throwIfSchemaOrError(error, 'Could not remove document.');
}

export async function updateGrievanceStatus(params: {
  grievanceId: string;
  currentStatus: GrievanceWorkflowStatus;
  nextStatus: GrievanceWorkflowStatus;
  remarks: string;
  rejectionReason?: string;
  isPublicToCitizen?: boolean;
  actor: PlatformProfile;
}): Promise<GrievanceDTO> {
  if (params.nextStatus === 'Rejected' && !params.rejectionReason?.trim()) {
    throw new Error('Please enter a rejection reason before rejecting a grievance.');
  }

  const updateFields: Record<string, unknown> = {
    status: params.nextStatus,
  };
  if (params.nextStatus === 'Rejected') {
    updateFields.rejection_reason = params.rejectionReason!.trim();
  }
  if (params.nextStatus === 'Resolved') {
    updateFields.resolved_at = new Date().toISOString();
  } else if (params.currentStatus === 'Resolved') {
    updateFields.resolved_at = null;
  }

  const { error: updErr } = await supabase
    .from('grievances')
    .update(updateFields)
    .eq('id', params.grievanceId);
  if (updErr) throwIfSchemaOrError(updErr, 'Could not update grievance status.');

  const { error: histErr } = await supabase.from('case_updates').insert({
    grievance_id: params.grievanceId,
    actor_id: String(params.actor.id),
    actor_role: params.actor.role,
    actor_name: params.actor.fullName,
    previous_status: params.currentStatus,
    status: params.nextStatus,
    official_remarks: params.remarks.trim(),
    is_public_to_citizen: params.isPublicToCitizen !== false,
  });
  if (histErr) throwIfSchemaOrError(histErr, 'Could not save status update remark.');

  await supabase.from('audit_logs').insert({
    actor_id: String(params.actor.id),
    actor_name: params.actor.fullName,
    actor_role: params.actor.role,
    entity_type: 'grievance',
    entity_id: params.grievanceId,
    action: `Changed status ${params.currentStatus} -> ${params.nextStatus}`,
    details: { remarks: params.remarks.trim() },
  });

  return getGrievanceDetail(params.grievanceId, params.actor);
}

export async function assignGrievance(params: {
  grievanceId: string;
  currentStatus: GrievanceWorkflowStatus;
  department: GovDepartment;
  officer: PlatformProfile | null;
  notes?: string;
  actor: PlatformProfile;
}): Promise<GrievanceDTO> {
  const nextStatus: GrievanceWorkflowStatus =
    params.currentStatus === 'Submitted' ||
    params.currentStatus === 'AI Analysed' ||
    params.currentStatus === 'Under Review'
      ? 'Assigned to Department'
      : params.currentStatus;

  const slaDueAt = new Date(
    Date.now() + (params.department.slaHours || 72) * 60 * 60 * 1000
  ).toISOString();

  const { error: assignErr } = await supabase.from('assignments').insert({
    grievance_id: params.grievanceId,
    department_id: String(params.department.id),
    officer_id: params.officer ? String(params.officer.id) : null,
    assigned_by_id: String(params.actor.id),
    notes: params.notes?.trim() || null,
  });
  if (assignErr) throwIfSchemaOrError(assignErr, 'Could not save assignment.');

  const { error: updErr } = await supabase
    .from('grievances')
    .update({
      department_id: String(params.department.id),
      assigned_officer_id: params.officer ? String(params.officer.id) : null,
      status: nextStatus,
      sla_due_at: slaDueAt,
    })
    .eq('id', params.grievanceId);
  if (updErr) throwIfSchemaOrError(updErr, 'Could not assign grievance.');

  const targetLabel = params.officer
    ? `${params.officer.fullName} (${params.department.name})`
    : params.department.name;

  await supabase.from('case_updates').insert({
    grievance_id: params.grievanceId,
    actor_id: String(params.actor.id),
    actor_role: params.actor.role,
    actor_name: params.actor.fullName,
    previous_status: params.currentStatus,
    status: nextStatus,
    official_remarks: `Assigned to ${targetLabel}.${params.notes?.trim() ? ` Note: ${params.notes.trim()}` : ''}`,
    is_public_to_citizen: true,
  });

  await supabase.from('audit_logs').insert({
    actor_id: String(params.actor.id),
    actor_name: params.actor.fullName,
    actor_role: params.actor.role,
    entity_type: 'grievance',
    entity_id: params.grievanceId,
    action: `Assigned to ${targetLabel}`,
    details: { departmentId: params.department.id, officerId: params.officer?.id ?? null },
  });

  return getGrievanceDetail(params.grievanceId, params.actor);
}

export async function reopenGrievance(params: {
  grievanceId: string;
  currentStatus: GrievanceWorkflowStatus;
  reason?: string;
  actor: PlatformProfile;
}): Promise<GrievanceDTO> {
  const cleanReason =
    params.reason?.trim().slice(0, 800) || 'Citizen requested reopening for further review.';

  const { error: updErr } = await supabase
    .from('grievances')
    .update({ status: 'Reopened', resolved_at: null })
    .eq('id', params.grievanceId);
  if (updErr) throwIfSchemaOrError(updErr, 'Could not reopen grievance.');

  const { error: histErr } = await supabase.from('case_updates').insert({
    grievance_id: params.grievanceId,
    actor_id: String(params.actor.id),
    actor_role: 'citizen',
    actor_name: params.actor.fullName,
    previous_status: params.currentStatus,
    status: 'Reopened',
    official_remarks: cleanReason,
    is_public_to_citizen: true,
  });
  if (histErr) throwIfSchemaOrError(histErr, 'Could not record reopening reason.');

  return getGrievanceDetail(params.grievanceId, params.actor);
}

export async function submitCitizenFeedback(params: {
  grievanceId: string;
  actor: PlatformProfile;
  rating: number;
  comment?: string;
  resolvedSatisfactorily: boolean;
}): Promise<void> {
  const { error } = await supabase.from('citizen_feedback').upsert(
    {
      grievance_id: params.grievanceId,
      citizen_id: String(params.actor.id),
      rating: params.rating,
      comment: params.comment?.trim() || null,
      resolved_satisfactorily: params.resolvedSatisfactorily,
    },
    { onConflict: 'grievance_id' }
  );
  if (error) throwIfSchemaOrError(error, 'Could not submit feedback.');
}

/* ==================== Notifications, Audit Logs & Analytics ==================== */
export async function listNotifications(userId: string): Promise<GovNotificationDTO[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(40);
  if (error) throwIfSchemaOrError(error, 'Could not load notifications.');
  return ((data ?? []) as Array<Record<string, unknown>>).map((n) => ({
    id: String(n.id),
    grievanceId: n.grievance_id ? String(n.grievance_id) : null,
    title: String(n.title),
    message: String(n.message),
    type: String(n.type ?? 'info'),
    read: Boolean(n.read),
    createdAt: String(n.created_at),
  }));
}

export async function markNotificationsRead(userId: string, id?: EntityId): Promise<void> {
  let query = supabase.from('notifications').update({ read: true }).eq('user_id', userId);
  if (id !== undefined) {
    query = query.eq('id', String(id));
  }
  const { error } = await query;
  if (error) throwIfSchemaOrError(error, 'Could not update notifications.');
}

export async function listAuditLogs(): Promise<AuditLogDTO[]> {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throwIfSchemaOrError(error, 'Could not load audit trail.');
  return ((data ?? []) as Array<Record<string, unknown>>).map((l) => ({
    id: String(l.id),
    actorName: String(l.actor_name),
    actorRole: String(l.actor_role),
    entityType: String(l.entity_type),
    entityId: String(l.entity_id),
    action: String(l.action),
    details: (l.details as Record<string, unknown>) ?? {},
    createdAt: String(l.created_at),
  }));
}

export async function computeGovAnalytics(params: {
  grievances: GrievanceDTO[];
  departments: GovDepartment[];
  staff: PlatformProfile[];
}): Promise<GovAnalyticsDTO> {
  const rows = params.grievances;
  const now = Date.now();
  const total = rows.length;
  const newSubmitted = rows.filter(
    (r) => r.status === 'Submitted' || r.status === 'AI Analysed'
  ).length;
  const pending = rows.filter((r) =>
    [
      'Submitted',
      'AI Analysed',
      'Under Review',
      'Assigned to Department',
      'Additional Information Required',
      'Reopened',
    ].includes(r.status)
  ).length;
  const inProgress = rows.filter(
    (r) => r.status === 'In Progress' || r.status === 'Action Taken'
  ).length;
  const resolved = rows.filter((r) => r.status === 'Resolved').length;
  const rejected = rows.filter((r) => r.status === 'Rejected').length;
  const overdue = rows.filter((r) => r.isOverdue).length;
  const resolutionRate = total > 0 ? Math.round((resolved / total) * 100) : 0;

  const resolvedDurations = rows
    .filter((r) => r.resolvedAt)
    .map(
      (r) =>
        (new Date(r.resolvedAt!).getTime() - new Date(r.createdAt).getTime()) / (1000 * 60 * 60)
    );
  const avgResolutionHours = resolvedDurations.length
    ? Math.round((resolvedDurations.reduce((a, b) => a + b, 0) / resolvedDurations.length) * 10) /
      10
    : 0;

  const { data: fbRows } = await supabase.from('citizen_feedback').select('rating');
  const allFeedback = (fbRows ?? []) as Array<{ rating: number }>;
  const avgFeedbackRating = allFeedback.length
    ? Math.round(
        (allFeedback.reduce((a, b) => a + Number(b.rating), 0) / allFeedback.length) * 10
      ) / 10
    : 0;

  const departmentStats = params.departments.map((d) => {
    const dr = rows.filter((r) => String(r.departmentId ?? '') === String(d.id));
    const resCount = dr.filter((r) => r.status === 'Resolved').length;
    return {
      departmentId: d.id,
      departmentName: d.name,
      code: d.code,
      total: dr.length,
      pending: dr.filter((r) =>
        [
          'Submitted',
          'AI Analysed',
          'Under Review',
          'Assigned to Department',
          'Additional Information Required',
          'Reopened',
        ].includes(r.status)
      ).length,
      inProgress: dr.filter((r) => r.status === 'In Progress' || r.status === 'Action Taken')
        .length,
      resolved: resCount,
      overdue: dr.filter((r) => r.isOverdue).length,
      resolutionRate: dr.length ? Math.round((resCount / dr.length) * 100) : 0,
    };
  });

  const catCount = new Map<string, number>();
  for (const r of rows) catCount.set(r.category, (catCount.get(r.category) ?? 0) + 1);
  const categoryBreakdown = [...catCount.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const officerWorkload = params.staff.map((s) => {
    const mine = rows.filter((r) => String(r.assignedOfficerId ?? '') === String(s.id));
    const rCount = mine.filter((r) => r.status === 'Resolved').length;
    return {
      officerId: s.id,
      officerName: s.fullName,
      departmentName: s.departmentName ?? 'Unassigned',
      assigned: mine.length,
      resolved: rCount,
      active: mine.length - rCount,
    };
  });

  const dayMap = new Map<string, { submitted: number; resolved: number }>();
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(now - i * 86400000).toISOString().slice(0, 10);
    dayMap.set(dt, { submitted: 0, resolved: 0 });
  }
  for (const r of rows) {
    const key = r.createdAt.slice(0, 10);
    if (dayMap.has(key)) dayMap.get(key)!.submitted += 1;
    if (r.resolvedAt) {
      const rKey = r.resolvedAt.slice(0, 10);
      if (dayMap.has(rKey)) dayMap.get(rKey)!.resolved += 1;
    }
  }
  const trendData = [...dayMap.entries()].map(([date, vals]) => ({
    date: date.slice(5),
    ...vals,
  }));

  return {
    totals: {
      total,
      newSubmitted,
      pending,
      inProgress,
      resolved,
      overdue,
      rejected,
      resolutionRate,
      avgResolutionHours,
      avgFeedbackRating,
      feedbackCount: allFeedback.length,
    },
    departmentStats,
    categoryBreakdown,
    officerWorkload,
    trendData,
    recentSubmissions: rows.slice(0, 6),
    urgentCases: rows
      .filter(
        (r) =>
          (r.priority === 'Critical' || r.priority === 'High') &&
          r.status !== 'Resolved' &&
          r.status !== 'Rejected'
      )
      .slice(0, 6),
  };
}

/* ==================== Supabase Realtime Subscriptions ==================== */
export function subscribeToGovernanceRealtime(params: {
  userId: string;
  onGrievanceChange: (grievanceId?: string) => void;
  onNotificationChange: () => void;
  onDepartmentChange: () => void;
}): () => void {
  const channel: RealtimeChannel = supabase
    .channel(`prajasetu-live-${params.userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'grievances' },
      (payload) => {
        const rec = (payload.new || payload.old) as { id?: string } | null;
        params.onGrievanceChange(rec?.id);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'case_updates' },
      (payload) => {
        const rec = (payload.new || payload.old) as { grievance_id?: string } | null;
        params.onGrievanceChange(rec?.grievance_id);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'ai_analyses' },
      (payload) => {
        const rec = (payload.new || payload.old) as { grievance_id?: string } | null;
        params.onGrievanceChange(rec?.grievance_id);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'assignments' },
      (payload) => {
        const rec = (payload.new || payload.old) as { grievance_id?: string } | null;
        params.onGrievanceChange(rec?.grievance_id);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'citizen_feedback' },
      (payload) => {
        const rec = (payload.new || payload.old) as { grievance_id?: string } | null;
        params.onGrievanceChange(rec?.grievance_id);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'grievance_documents' },
      (payload) => {
        const rec = (payload.new || payload.old) as { grievance_id?: string } | null;
        params.onGrievanceChange(rec?.grievance_id);
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${params.userId}`,
      },
      () => {
        params.onNotificationChange();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'departments' },
      () => {
        params.onDepartmentChange();
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
