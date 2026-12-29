import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  runCivicGrievanceWorkflow,
  runLegalFirstAidWorkflow,
  runRepresentativeAnalyticsWorkflow,
} from './server/agents.ts';
import {
  DEFAULT_FORM_TEMPLATES,
  lookupDistrictCoords,
  parseValidatedUpload,
  sanitizeGrievanceCategory,
} from './server/catalog.ts';
import { isAiConfigured, mapGeminiError } from './server/gemini.ts';
import {
  analyzeGrievanceWithAi,
  extractUploadedDocument,
  generateGovernanceIntelligence,
  runCitizenAgentTurn,
  runOfficerAssistantTurn,
  synthesizeSpeechWav,
  transcribeAndDetectSpeech,
} from './server/governanceAi.ts';
import {
  CATEGORY_DEPT_CODE_MAP,
  isMissingSchemaError,
} from './server/supabaseServer.ts';
import {
  isStaffRole,
  requireAuth,
  requireRoles,
  type AuthRequest,
  type ProfileRow,
} from './src/middleware/auth.ts';
import type { FormFieldDef } from './src/db/schema.ts';
import type { BudgetSector, Ticket } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

/* ================= Validation Schemas ================= */
const LocationSchema = z
  .object({
    district: z.string().max(100).optional(),
    constituency: z.string().max(120).optional(),
    ward: z.string().max(100).optional(),
    locality: z.string().max(160).optional(),
  })
  .optional();

const CivicRequestSchema = z
  .object({
    text: z.string().max(4000).optional().default(''),
    language: z.enum(['telugu', 'tenglish', 'english']).default('tenglish'),
    imageDataUrl: z.string().max(8_000_000).optional(),
    existingIds: z.array(z.string().max(32)).max(500).optional().default([]),
    location: LocationSchema,
  })
  .refine((data) => data.text.trim().length > 0 || Boolean(data.imageDataUrl), {
    message: 'Please speak or type your complaint, or attach a photo before submitting.',
  });

const LegalRequestSchema = z.object({
  text: z.string().trim().min(5).max(4000),
  language: z.enum(['telugu', 'tenglish', 'english']).default('tenglish'),
});

const AnalyticsRequestSchema = z.object({
  tickets: z.array(z.record(z.string(), z.unknown())).max(500),
  budgetSectors: z.array(z.record(z.string(), z.unknown())).max(20),
});

const UploadDocSchema = z.object({
  name: z.string().trim().min(1).max(160),
  dataUrl: z.string().min(20).max(8_500_000),
  documentType: z.string().max(80).optional().default('supporting_evidence'),
  documentId: z.string().uuid().optional(),
  storagePath: z.string().max(300).optional(),
  contextHint: z.string().max(240).optional(),
});

const CreateTaskSchema = z.object({
  title: z.string().trim().min(3).max(160).optional().default('AI Voice Service Request'),
  templateCode: z.string().max(80).optional(),
  language: z.enum(['telugu', 'tenglish', 'english']).optional().default('english'),
  taskType: z
    .enum(['form_assistance', 'grievance_submission', 'document_package'])
    .optional()
    .default('form_assistance'),
});

const AgentMessageSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  language: z.enum(['auto', 'telugu', 'tenglish', 'english']).optional().default('english'),
  autoDetect: z.boolean().optional().default(true),
  inputMode: z.enum(['text', 'voice']).optional().default('text'),
  durationMs: z.number().int().min(0).max(600000).optional(),
});

const ApprovalDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'edit', 'cancel']),
  note: z.string().max(1000).optional(),
  extraConfirmed: z.boolean().optional().default(false),
  edited: z
    .object({
      title: z.string().trim().min(2).max(160).optional(),
      informationToShare: z.string().trim().min(2).max(4000).optional(),
      destination: z.string().trim().min(2).max(240).optional(),
    })
    .optional(),
});

const OfficerAssistantSchema = z.object({
  question: z.string().trim().min(2).max(3000),
  grievanceId: z.string().max(40).optional(),
});

/* ================= Helpers ================= */
function computeMissingFields(fields: FormFieldDef[], data: Record<string, string>): string[] {
  return fields
    .filter((f) => f.required && !String(data[f.key] ?? '').trim())
    .map((f) => f.label);
}

interface SbDeptRow {
  id: string;
  name: string;
  code: string;
  sla_hours: number;
}

interface SbTplRow {
  id: string;
  code: string;
  title: string;
  category: string;
  department_name: string;
  description: string;
  eligibility_notes: string;
  required_documents: string[];
  official_portal_url: string | null;
  api_connected: boolean;
  fields_schema: FormFieldDef[];
}

async function listDepartmentsSb(sb: SupabaseClient): Promise<SbDeptRow[]> {
  const { data, error } = await sb
    .from('departments')
    .select('id, name, code, sla_hours')
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as SbDeptRow[];
}

async function matchDepartmentByCategorySb(
  sb: SupabaseClient,
  category: string
): Promise<SbDeptRow | null> {
  const depts = await listDepartmentsSb(sb);
  const code = CATEGORY_DEPT_CODE_MAP[category] ?? 'GEN';
  return depts.find((d) => d.code === code) ?? depts[0] ?? null;
}

async function listTemplatesSb(sb: SupabaseClient): Promise<SbTplRow[]> {
  const { data, error } = await sb
    .from('form_templates')
    .select('*')
    .order('title', { ascending: true });
  if (error) throw error;
  return (data ?? []) as SbTplRow[];
}

export async function runAndPersistGrievanceAnalysisSb(
  sb: SupabaseClient,
  actor: ProfileRow,
  grievanceId: string
): Promise<void> {
  if (!isAiConfigured()) return;

  const { data: g, error: gErr } = await sb
    .from('grievances')
    .select('*')
    .eq('id', grievanceId)
    .maybeSingle();

  if (gErr || !g) return;

  const { data: docs } = await sb
    .from('grievance_documents')
    .select('id')
    .eq('grievance_id', grievanceId);
  const docIds = (docs ?? []).map((d: { id: string }) => d.id);

  let docSummaries: string[] = [];
  if (docIds.length > 0) {
    const { data: extractions } = await sb
      .from('document_extractions')
      .select('detected_document_type, summary, extracted_facts')
      .in('document_id', docIds);
    docSummaries = (extractions ?? []).map(
      (ex: { detected_document_type: string; summary: string; extracted_facts: string[] }) =>
        `[${ex.detected_document_type}] ${ex.summary} Facts: ${(ex.extracted_facts || []).join('; ')}`
    );
  }

  const { data: recentRows } = await sb
    .from('grievances')
    .select('id, title, category, district, ward, locality')
    .order('created_at', { ascending: false })
    .limit(35);

  const deptRows = await listDepartmentsSb(sb);
  const analysisResult = await analyzeGrievanceWithAi({
    grievance: {
      id: g.id,
      title: g.title,
      description: g.description,
      category: g.category,
      subcategory: g.subcategory,
      district: g.district,
      constituency: g.constituency,
      ward: g.ward,
      locality: g.locality,
      language: g.language,
    },
    documentSummaries: docSummaries,
    existingRecentGrievances: (recentRows ?? []) as Array<{
      id: string;
      title: string;
      category: string;
      district: string | null;
      ward: string | null;
      locality: string | null;
    }>,
    departmentNames: deptRows.map((d) => d.name),
  });

  const matchedDept =
    deptRows.find(
      (d) => d.name.toLowerCase() === analysisResult.recommendedDepartmentName.toLowerCase()
    ) ?? (await matchDepartmentByCategorySb(sb, analysisResult.recommendedCategory));

  await sb.from('ai_analyses').insert({
    grievance_id: g.id,
    detected_language: analysisResult.detectedLanguage,
    problem_summary: analysisResult.problemSummary,
    recommended_category: analysisResult.recommendedCategory,
    recommended_subcategory: analysisResult.recommendedSubcategory,
    recommended_department_name: analysisResult.recommendedDepartmentName,
    recommended_priority: analysisResult.recommendedPriority,
    confidence: analysisResult.confidence,
    confidence_explanation: analysisResult.confidenceExplanation,
    relevant_authority: analysisResult.relevantAuthority,
    applicable_procedures: analysisResult.applicableProcedures,
    legal_or_policy_notes: analysisResult.legalOrPolicyNotes,
    required_documents: analysisResult.requiredDocuments,
    missing_questions: analysisResult.missingQuestions,
    solution_steps: analysisResult.solutionSteps,
    english_draft: analysisResult.englishDraft,
    telugu_draft: analysisResult.teluguDraft,
    official_response_draft: analysisResult.officialResponseDraft,
    suggested_admin_actions: analysisResult.suggestedAdminActions,
    duplicate_grievance_ids: analysisResult.duplicateGrievanceIds,
    needs_professional_advice: analysisResult.needsProfessionalAdvice,
    professional_advice_reason: analysisResult.professionalAdviceReason,
    grounded_sources: analysisResult.groundedSources,
  });

  const nextStatus = g.status === 'Submitted' ? 'AI Analysed' : g.status;
  await sb
    .from('grievances')
    .update({
      ai_summary: analysisResult.problemSummary,
      priority: analysisResult.recommendedPriority,
      priority_reason: analysisResult.priorityReason,
      category:
        g.category === 'Other Public Grievances'
          ? analysisResult.recommendedCategory
          : g.category,
      subcategory: g.subcategory || analysisResult.recommendedSubcategory,
      department_id: g.department_id ?? matchedDept?.id ?? null,
      status: nextStatus,
    })
    .eq('id', g.id);

  await sb.from('case_updates').insert({
    grievance_id: g.id,
    actor_id: actor.id,
    actor_role: 'ai',
    actor_name: 'PrajaSetu AI',
    previous_status: g.status,
    status: nextStatus,
    official_remarks: `AI analysis complete. Recommended priority: ${analysisResult.recommendedPriority}. Suggested department: ${analysisResult.recommendedDepartmentName}. Advisory guidance and bilingual drafts are ready.`,
    is_public_to_citizen: true,
  });
}

async function hydrateTaskSb(sb: SupabaseClient, taskRow: Record<string, unknown>) {
  const taskId = String(taskRow.id);
  const { data: steps } = await sb
    .from('task_steps')
    .select('*')
    .eq('task_id', taskId)
    .order('step_order', { ascending: true });

  const { data: subs } = await sb
    .from('form_submissions')
    .select('*')
    .eq('task_id', taskId)
    .order('updated_at', { ascending: false })
    .limit(1);

  let formSubmissionDTO = null;
  const sub = subs?.[0] as Record<string, unknown> | undefined;
  if (sub) {
    const { data: tpl } = await sb
      .from('form_templates')
      .select('*')
      .eq('id', String(sub.template_id))
      .maybeSingle();
    if (tpl) {
      formSubmissionDTO = {
        id: sub.id,
        templateId: tpl.id,
        templateCode: tpl.code,
        templateTitle: tpl.title,
        apiConnected: tpl.api_connected,
        officialPortalUrl: tpl.official_portal_url,
        fieldsSchema: tpl.fields_schema,
        filledData: sub.filled_data ?? {},
        validationWarnings: sub.validation_warnings ?? [],
        missingFields: sub.missing_fields ?? [],
        status: sub.status,
        referenceNumber: sub.reference_number ?? null,
      };
    }
  }

  const { data: approvals } = await sb
    .from('action_approvals')
    .select('*')
    .eq('task_id', taskId)
    .order('created_at', { ascending: false });

  const aprList = (approvals ?? []) as Array<Record<string, unknown>>;
  const aprIds = aprList.map((a) => String(a.id));
  const { data: logs } = aprIds.length
    ? await sb
        .from('action_execution_logs')
        .select('*')
        .in('approval_id', aprIds)
        .order('created_at', { ascending: false })
    : { data: [] };
  const logList = (logs ?? []) as Array<Record<string, unknown>>;

  return {
    id: taskRow.id,
    conversationId: taskRow.conversation_id ?? null,
    grievanceId: taskRow.grievance_id ?? null,
    taskType: taskRow.task_type,
    title: taskRow.title,
    currentStage: taskRow.current_stage,
    status: taskRow.status,
    planSummary: taskRow.plan_summary ?? null,
    collectedData: (taskRow.collected_data as Record<string, string>) ?? {},
    createdAt: taskRow.created_at,
    updatedAt: taskRow.updated_at,
    steps: (steps ?? []).map((s: Record<string, unknown>) => ({
      id: s.id,
      stepOrder: s.step_order,
      title: s.title,
      description: s.description,
      status: s.status,
      completedAt: s.completed_at ?? null,
    })),
    formSubmission: formSubmissionDTO,
    approvals: aprList.map((a) => ({
      id: a.id,
      taskId: a.task_id ?? null,
      grievanceId: a.grievance_id ?? null,
      formSubmissionId: a.form_submission_id ?? null,
      actionType: a.action_type,
      title: a.title,
      summary: a.summary,
      destination: a.destination,
      destinationUrl: a.destination_url ?? null,
      informationToShare: a.information_to_share,
      canAutoExecute: Boolean(a.can_auto_execute),
      requiresExtraConfirmation: Boolean(a.requires_extra_confirmation),
      manualSteps: (a.manual_steps as string[]) ?? [],
      status: a.status,
      version: Number(a.version ?? 1),
      citizenNote: a.citizen_note ?? null,
      decidedAt: a.decided_at ?? null,
      createdAt: a.created_at,
      logs: logList
        .filter((l) => l.approval_id === a.id)
        .map((l) => ({
          id: l.id,
          actionPerformed: l.action_performed,
          executionStatus: l.execution_status,
          verified: Boolean(l.verified),
          verificationDetails: l.verification_details ?? null,
          createdAt: l.created_at,
        })),
    })),
  };
}

/* ================= Express App ================= */
async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  /* ---------------- Health ---------------- */
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiReady: isAiConfigured(),
      mode: 'supabase-postgresql',
    });
  });

  /* ---------------- Grievance AI Analysis & Document Extraction ---------------- */
  app.post('/api/grievances/:id/analyze', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sb = req.sb!;
      const actor = req.profile!;
      const grievanceId = String(req.params.id);

      const { data: row, error: fetchErr } = await sb
        .from('grievances')
        .select('id')
        .eq('id', grievanceId)
        .maybeSingle();

      if (fetchErr) {
        if (isMissingSchemaError(fetchErr)) {
          res.status(503).json({
            error: 'Run supabase/schema.sql in Supabase SQL Editor first.',
            code: 'SCHEMA_SETUP_REQUIRED',
          });
          return;
        }
        throw fetchErr;
      }

      if (!row) {
        res.status(404).json({ error: 'Grievance not found or access denied.' });
        return;
      }
      if (!isAiConfigured()) {
        res.status(503).json({ error: 'AI service is not configured yet.' });
        return;
      }

      await runAndPersistGrievanceAnalysisSb(sb, actor, grievanceId);
      res.json({ ok: true, grievanceId });
    } catch (err) {
      console.error('[POST /api/grievances/:id/analyze]', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/documents/extract', requireAuth, async (req: AuthRequest, res) => {
    const parsed = UploadDocSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document payload.' });
      return;
    }

    if (!isAiConfigured()) {
      res.status(503).json({
        error: 'AI service is not configured yet.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    try {
      const { mimeType, buffer } = parseValidatedUpload(parsed.data.dataUrl);
      const extracted = await extractUploadedDocument({
        mimeType,
        buffer,
        originalName: parsed.data.name,
        contextHint: parsed.data.contextHint || parsed.data.documentType,
      });

      let savedExtraction = null;
      if (parsed.data.documentId) {
        const { data: extRow, error: extErr } = await req.sb!
          .from('document_extractions')
          .insert({
            document_id: parsed.data.documentId,
            owner_id: req.profile!.id,
            detected_document_type: extracted.detectedDocumentType,
            summary: extracted.summary,
            extracted_fields: extracted.extractedFields,
            extracted_facts: extracted.extractedFacts,
            missing_fields: extracted.missingFields,
            inconsistencies: extracted.inconsistencies,
          })
          .select('*')
          .maybeSingle();
        if (!extErr && extRow) {
          savedExtraction = {
            id: extRow.id,
            detectedDocumentType: extRow.detected_document_type,
            summary: extRow.summary,
            extractedFields: extRow.extracted_fields ?? {},
            extractedFacts: extRow.extracted_facts ?? [],
            missingFields: extRow.missing_fields ?? [],
            inconsistencies: extRow.inconsistencies ?? [],
            confirmedByCitizen: Boolean(extRow.confirmed_by_citizen),
          };
        }
      }

      res.json({
        extraction: savedExtraction ?? {
          id: `ext-${Date.now()}`,
          ...extracted,
          confirmedByCitizen: false,
        },
      });
    } catch (err) {
      console.error('[POST /api/documents/extract]', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/documents/:docId/confirm-extraction', requireAuth, async (req: AuthRequest, res) => {
    const docId = String(req.params.docId);
    const { error } = await req.sb!
      .from('document_extractions')
      .update({ confirmed_by_citizen: true, confirmed_at: new Date().toISOString() })
      .eq('document_id', docId)
      .eq('owner_id', req.profile!.id);
    if (error) {
      res.status(400).json({ error: 'Could not confirm document extraction.' });
      return;
    }
    res.json({ ok: true });
  });

  /* ---------------- Government AI Intelligence & Officer Assistant ---------------- */
  app.post(
    '/api/gov/intelligence',
    requireRoles('government_officer', 'department_head', 'super_admin'),
    async (req: AuthRequest, res) => {
      try {
        const { data: rawRows, error } = await req.sb!
          .from('grievances')
          .select('id, title, category, district, ward, locality, priority, status, latitude, longitude, created_at')
          .order('created_at', { ascending: false })
          .limit(500);

        if (error) throw error;

        const rows = (rawRows ?? []) as Array<{
          id: string;
          title: string;
          category: string;
          district: string | null;
          ward: string | null;
          locality: string | null;
          priority: string;
          status: string;
          latitude: number | null;
          longitude: number | null;
          created_at: string;
        }>;

        const mapPoints = rows
          .map((r) => {
            const fallback = lookupDistrictCoords(r.district);
            const lat = r.latitude ?? fallback?.lat;
            const lng = r.longitude ?? fallback?.lng;
            if (!lat || !lng) return null;
            return {
              id: r.id,
              title: r.title,
              category: r.category,
              district: r.district || 'Andhra Pradesh',
              ward: r.ward,
              locality: r.locality,
              priority: r.priority,
              status: r.status,
              latitude: lat,
              longitude: lng,
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));

        const intel = await generateGovernanceIntelligence(rows);
        res.json({ ...intel, mapPoints });
      } catch (err) {
        console.error('[POST /api/gov/intelligence]', err);
        const mapped = mapGeminiError(err);
        res.status(mapped.status).json({ error: mapped.message });
      }
    }
  );

  app.post(
    '/api/gov/assistant',
    requireRoles('government_officer', 'department_head', 'super_admin'),
    async (req: AuthRequest, res) => {
      const parsed = OfficerAssistantSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please enter a valid question.' });
        return;
      }
      try {
        const actor = req.profile!;
        const { data: rowsData, error } = await req.sb!
          .from('grievances')
          .select('id, title, category, status, priority, district, ward, locality, description')
          .order('updated_at', { ascending: false })
          .limit(300);
        if (error) throw error;

        const rows = (rowsData ?? []) as Array<{
          id: string;
          title: string;
          category: string;
          status: string;
          priority: string;
          district: string | null;
          ward: string | null;
          locality: string | null;
          description: string;
        }>;

        const portfolioSummary = `Total authorized cases: ${rows.length}. Resolved: ${rows.filter((r) => r.status === 'Resolved').length}. Critical: ${rows.filter((r) => r.priority === 'Critical').length}. High: ${rows.filter((r) => r.priority === 'High').length}. Categories: ${[...new Set(rows.map((r) => r.category))].slice(0, 6).join(', ') || 'None yet'}.`;

        let grievanceContext = '';
        if (parsed.data.grievanceId) {
          const g = rows.find((r) => r.id === parsed.data.grievanceId);
          if (g) {
            grievanceContext = `ID: ${g.id}\nTitle: ${g.title}\nCategory: ${g.category}\nStatus: ${g.status}\nPriority: ${g.priority}\nLocation: ${[g.locality, g.ward, g.district].filter(Boolean).join(', ') || 'Unspecified'}\nDescription: ${g.description}`;
          }
        }

        const reply = await runOfficerAssistantTurn({
          question: parsed.data.question,
          officerName: actor.fullName,
          officerRole: actor.role,
          grievanceContext: grievanceContext || undefined,
          portfolioSummary,
        });
        res.json({ reply });
      } catch (err) {
        console.error('[POST /api/gov/assistant]', err);
        const mapped = mapGeminiError(err);
        res.status(mapped.status).json({ error: mapped.message });
      }
    }
  );

  /* ---------------- Authenticated Agentic Voice AI Workspace (Supabase Backed) ---------------- */
  app.get('/api/agent/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sb = req.sb!;
      const { data: rows, error } = await sb
        .from('ai_tasks')
        .select('*')
        .eq('user_id', req.profile!.id)
        .order('updated_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      const hydrated = await Promise.all((rows ?? []).map((t) => hydrateTaskSb(sb, t)));
      res.json({ tasks: hydrated });
    } catch (err) {
      console.error('[GET /api/agent/tasks]', err);
      res.status(500).json({ error: 'Could not load AI tasks.' });
    }
  });

  app.post('/api/agent/tasks', requireAuth, async (req: AuthRequest, res) => {
    const parsed = CreateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task request.' });
      return;
    }
    try {
      const sb = req.sb!;
      const actor = req.profile!;

      const { data: conv, error: convErr } = await sb
        .from('ai_conversations')
        .insert({
          user_id: actor.id,
          title: parsed.data.title,
          language: parsed.data.language,
        })
        .select('*')
        .single();
      if (convErr) throw convErr;

      const { data: task, error: taskErr } = await sb
        .from('ai_tasks')
        .insert({
          user_id: actor.id,
          conversation_id: conv.id,
          task_type: parsed.data.taskType,
          title: parsed.data.title,
          current_stage: 'Understanding Request',
          status: 'active',
          plan_summary:
            'Listen to request, identify matching service, collect required details, populate form, request explicit approval, execute/guide, and verify.',
        })
        .select('*')
        .single();
      if (taskErr) throw taskErr;

      const stageTitles = [
        ['Understanding Request', 'Listen and identify the right department or government form'],
        ['Collecting Information', 'Gather missing details conversationally or from documents'],
        ['Preparing Documents', 'Organize evidence and verify required supporting papers'],
        ['Filling Form', 'Automatically populate and validate application fields'],
        ['Awaiting Approval', 'Obtain explicit citizen permission before any consequential action'],
        ['Executing Action', 'Submit through supported service or prepare manual submission package'],
        ['Verifying Result', 'Confirm execution status and record reference details honestly'],
        ['Completed', 'Deliver final acknowledgement and next steps'],
      ];

      await sb.from('task_steps').insert(
        stageTitles.map(([title, description], idx) => ({
          task_id: task.id,
          step_order: idx + 1,
          title,
          description,
          status: idx === 0 ? 'in_progress' : 'pending',
        }))
      );

      if (parsed.data.templateCode) {
        const { data: tpl } = await sb
          .from('form_templates')
          .select('*')
          .eq('code', parsed.data.templateCode)
          .maybeSingle();
        if (tpl) {
          const schema = (tpl.fields_schema ?? []) as FormFieldDef[];
          await sb.from('form_submissions').insert({
            template_id: tpl.id,
            task_id: task.id,
            user_id: actor.id,
            filled_data: {},
            missing_fields: computeMissingFields(schema, {}),
            validation_warnings: [],
            status: 'draft',
          });
          await sb
            .from('ai_tasks')
            .update({ title: tpl.title, current_stage: 'Collecting Information' })
            .eq('id', task.id);
        }
      }

      const greeting =
        parsed.data.language === 'telugu'
          ? 'నమస్కారం! నేను మీ ప్రజాసేతు AI అసిస్టెంట్. మీ సమస్య లేదా మీరు అప్లై చేయాలనుకునే ప్రభుత్వ పథకం గురించి వాయిస్ లేదా టెక్స్ట్ ద్వారా చెప్పండి. నేను దశలవారీగా సహాయం చేసి, ఫారమ్ నింపి, మీ అనుమతితోనే ముందుకు వెళ్తాను.'
          : parsed.data.language === 'tenglish'
            ? 'Namaskaram! Nenu mee PrajaSetu AI voice assistant. Mee samasya leda apply cheyalsina government scheme gurinchi cheppandi — nenu form details collect chesi, mee permission tho matrame next step chestanu.'
            : 'Hello! I am your PrajaSetu AI assistant. Tell me by voice or text about the issue you are facing or the government scheme you want to apply for. I will help prepare your form and documents step by step, and always ask for your permission before taking any important action.';

      await sb.from('conversation_messages').insert({
        conversation_id: conv.id,
        sender: 'ai',
        sender_name: 'PrajaSetu AI',
        language: parsed.data.language,
        text: greeting,
        spoken_reply: greeting,
        input_mode: 'text',
      });

      const { data: freshTask } = await sb
        .from('ai_tasks')
        .select('*')
        .eq('id', task.id)
        .single();

      res.status(201).json({
        task: await hydrateTaskSb(sb, freshTask ?? task),
        conversationId: conv.id,
      });
    } catch (err) {
      console.error('[POST /api/agent/tasks]', err);
      res.status(500).json({ error: 'Could not start AI task session.' });
    }
  });

  app.get('/api/agent/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
    const convId = String(req.params.id);
    const sb = req.sb!;
    const { data: conv } = await sb
      .from('ai_conversations')
      .select('*')
      .eq('id', convId)
      .maybeSingle();

    if (!conv || (conv.user_id !== req.profile!.id && !isStaffRole(req.profile!.role))) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const { data: msgs } = await sb
      .from('conversation_messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true });

    res.json({
      conversation: {
        id: conv.id,
        title: conv.title,
        language: conv.language,
        createdAt: conv.created_at,
        updatedAt: conv.updated_at,
      },
      messages: (msgs ?? []).map((m: Record<string, unknown>) => ({
        id: m.id,
        sender: m.sender,
        senderName: m.sender_name,
        language: m.language,
        text: m.text,
        spokenReply: m.spoken_reply ?? null,
        inputMode: m.input_mode,
        createdAt: m.created_at,
      })),
    });
  });

  app.post('/api/agent/conversations/:id/message', requireAuth, async (req: AuthRequest, res) => {
    const convId = String(req.params.id);
    const parsed = AgentMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid message payload.' });
      return;
    }

    try {
      const sb = req.sb!;
      const actor = req.profile!;

      const { data: conv } = await sb
        .from('ai_conversations')
        .select('*')
        .eq('id', convId)
        .maybeSingle();

      if (!conv || conv.user_id !== actor.id) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }

      const { data: task } = await sb
        .from('ai_tasks')
        .select('*')
        .eq('conversation_id', convId)
        .maybeSingle();

      const initialUserLanguage = parsed.data.language === 'auto' ? 'english' : parsed.data.language;

      const { data: userMsg } = await sb
        .from('conversation_messages')
        .insert({
          conversation_id: convId,
          sender: 'user',
          sender_name: actor.fullName,
          language: initialUserLanguage,
          text: parsed.data.text,
          input_mode: parsed.data.inputMode,
        })
        .select('id')
        .single();

      if (parsed.data.inputMode === 'voice') {
        await sb.from('voice_transcripts').insert({
          conversation_id: convId,
          message_id: userMsg?.id ?? null,
          user_id: actor.id,
          language: initialUserLanguage,
          raw_transcript: parsed.data.text,
          duration_ms: parsed.data.durationMs ?? null,
        });
      }

      const { data: historyRows } = await sb
        .from('conversation_messages')
        .select('sender, text')
        .eq('conversation_id', convId)
        .order('created_at', { ascending: true });

      const templates = await listTemplatesSb(sb);
      const mappedTemplates = templates.map((t) => ({
        code: t.code,
        title: t.title,
        category: t.category,
        eligibilityNotes: t.eligibility_notes,
        apiConnected: t.api_connected,
        officialPortalUrl: t.official_portal_url,
        fieldsSchema: t.fields_schema,
      }));

      let activeSub: Record<string, unknown> | null = null;
      if (task) {
        const { data: subRows } = await sb
          .from('form_submissions')
          .select('*')
          .eq('task_id', task.id)
          .order('updated_at', { ascending: false })
          .limit(1);
        activeSub = (subRows?.[0] as Record<string, unknown>) ?? null;
      }

      let activeTpl = activeSub
        ? templates.find((t) => t.id === activeSub!.template_id) ?? null
        : null;

      const { data: userDocs } = await sb
        .from('grievance_documents')
        .select('id')
        .eq('owner_id', actor.id)
        .order('created_at', { ascending: false })
        .limit(5);

      const docIds = (userDocs ?? []).map((d: { id: string }) => d.id);
      const { data: docExts } = docIds.length
        ? await sb.from('document_extractions').select('*').in('document_id', docIds)
        : { data: [] };

      const turn = await runCitizenAgentTurn({
        userMessage: parsed.data.text,
        language: parsed.data.language,
        autoDetect: parsed.data.autoDetect,
        history: (historyRows ?? []).map((h: { sender: string; text: string }) => ({
          sender: h.sender,
          text: h.text,
        })),
        templates: mappedTemplates,
        activeForm:
          activeTpl && activeSub
            ? {
                code: activeTpl.code,
                title: activeTpl.title,
                filledData: (activeSub.filled_data as Record<string, string>) ?? {},
                fieldsSchema: activeTpl.fields_schema,
                apiConnected: activeTpl.api_connected,
                officialPortalUrl: activeTpl.official_portal_url,
              }
            : null,
        documentExtractions: (docExts ?? []).map((e: Record<string, unknown>) => ({
          type: String(e.detected_document_type ?? ''),
          summary: String(e.summary ?? ''),
          fields: (e.extracted_fields as Record<string, string>) ?? {},
        })),
        currentStage: String(task?.current_stage || 'Understanding Request'),
      });

      if (task && !activeTpl && turn.recommendedFormCode) {
        const matched = templates.find((t) => t.code === turn.recommendedFormCode);
        if (matched) {
          activeTpl = matched;
          const { data: createdSub } = await sb
            .from('form_submissions')
            .insert({
              template_id: matched.id,
              task_id: task.id,
              user_id: actor.id,
              filled_data: {},
              missing_fields: computeMissingFields(matched.fields_schema, {}),
              validation_warnings: [],
              status: 'draft',
            })
            .select('*')
            .single();
          activeSub = createdSub as Record<string, unknown>;
          await sb.from('ai_tasks').update({ title: matched.title }).eq('id', task.id);
        }
      }

      if (task && activeSub && activeTpl && Object.keys(turn.extractedFormValues).length > 0) {
        const existingFilled = (activeSub.filled_data as Record<string, string>) ?? {};
        const merged = { ...existingFilled, ...turn.extractedFormValues };
        const missing = computeMissingFields(activeTpl.fields_schema, merged);
        await sb
          .from('form_submissions')
          .update({
            filled_data: merged,
            missing_fields: missing,
            validation_warnings: turn.validationWarnings,
          })
          .eq('id', String(activeSub.id));
        await sb
          .from('ai_tasks')
          .update({
            collected_data: {
              ...((task.collected_data as Record<string, string>) ?? {}),
              ...turn.extractedFormValues,
            },
          })
          .eq('id', task.id);
      }

      if (task) {
        await sb
          .from('ai_tasks')
          .update({ current_stage: turn.suggestedTaskStage })
          .eq('id', task.id);

        const stageOrder = [
          'Understanding Request',
          'Collecting Information',
          'Preparing Documents',
          'Filling Form',
          'Awaiting Approval',
          'Executing Action',
          'Verifying Result',
          'Completed',
        ];
        const idx = stageOrder.indexOf(turn.suggestedTaskStage);
        if (idx >= 0) {
          const { data: allSteps } = await sb
            .from('task_steps')
            .select('id, step_order')
            .eq('task_id', task.id);
          for (const st of (allSteps ?? []) as Array<{ id: string; step_order: number }>) {
            const stStatus =
              st.step_order - 1 < idx
                ? 'completed'
                : st.step_order - 1 === idx
                  ? 'in_progress'
                  : 'pending';
            await sb
              .from('task_steps')
              .update({
                status: stStatus,
                completed_at: stStatus === 'completed' ? new Date().toISOString() : null,
              })
              .eq('id', st.id);
          }
        }
      }

      if (task && turn.proposedApproval) {
        await sb.from('action_approvals').insert({
          task_id: task.id,
          form_submission_id: activeSub?.id ?? null,
          user_id: actor.id,
          action_type: turn.proposedApproval.action_type,
          title: turn.proposedApproval.title,
          summary: turn.proposedApproval.summary,
          destination: turn.proposedApproval.destination,
          destination_url: turn.proposedApproval.destinationUrl ?? null,
          information_to_share: turn.proposedApproval.information_to_share,
          can_auto_execute:
            Boolean(turn.proposedApproval.can_auto_execute) && Boolean(activeTpl?.api_connected),
          requires_extra_confirmation: Boolean(turn.proposedApproval.requires_extra_confirmation),
          manual_steps: turn.proposedApproval.manual_steps ?? [],
          status: 'pending_approval',
          version: 1,
        });
        if (activeSub) {
          await sb
            .from('form_submissions')
            .update({ status: 'awaiting_approval' })
            .eq('id', String(activeSub.id));
        }
      }

      const { data: aiMsg, error: aiMsgErr } = await sb
        .from('conversation_messages')
        .insert({
          conversation_id: convId,
          sender: 'ai',
          sender_name: 'PrajaSetu AI',
          language: turn.detectedLanguage,
          text: turn.displayText,
          spoken_reply: turn.spokenReply,
          input_mode: 'text',
        })
        .select('*')
        .single();
      if (aiMsgErr) throw aiMsgErr;

      let hydratedTask = null;
      if (task) {
        const { data: freshTask } = await sb
          .from('ai_tasks')
          .select('*')
          .eq('id', task.id)
          .single();
        if (freshTask) hydratedTask = await hydrateTaskSb(sb, freshTask);
      }

      res.json({
        reply: {
          id: aiMsg.id,
          sender: aiMsg.sender,
          senderName: aiMsg.sender_name,
          language: aiMsg.language,
          text: aiMsg.text,
          spokenReply: aiMsg.spoken_reply ?? null,
          inputMode: aiMsg.input_mode,
          createdAt: aiMsg.created_at,
        },
        task: hydratedTask,
      });
    } catch (err) {
      console.error('[POST /api/agent/conversations/:id/message]', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/agent/upload-document', requireAuth, async (req: AuthRequest, res) => {
    const parsed = UploadDocSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload payload.' });
      return;
    }
    try {
      const sb = req.sb!;
      const actor = req.profile!;
      const { mimeType, buffer } = parseValidatedUpload(parsed.data.dataUrl);
      const safeName = path.basename(parsed.data.name).slice(0, 140);
      let storagePath = parsed.data.storagePath;

      if (!storagePath) {
        const ext =
          mimeType === 'application/pdf'
            ? 'pdf'
            : mimeType === 'image/png'
              ? 'png'
              : mimeType === 'image/webp'
                ? 'webp'
                : 'jpg';
        storagePath = `${actor.id}/agent-documents/${crypto.randomBytes(8).toString('hex')}.${ext}`;
        const { error: upErr } = await sb.storage
          .from('app-files')
          .upload(storagePath, buffer, { contentType: mimeType, upsert: false });
        if (upErr) throw upErr;
      }

      const { data: doc, error: docErr } = await sb
        .from('grievance_documents')
        .insert({
          owner_id: actor.id,
          original_name: safeName,
          storage_path: storagePath,
          mime_type: mimeType,
          size_bytes: buffer.length,
          document_type: parsed.data.documentType,
        })
        .select('*')
        .single();
      if (docErr) throw docErr;

      const extracted = isAiConfigured()
        ? await extractUploadedDocument({
            mimeType,
            buffer,
            originalName: safeName,
            contextHint: 'Supporting document uploaded during AI Voice Assistant form filling.',
          })
        : null;

      let extRow = null;
      if (extracted) {
        const { data: extData } = await sb
          .from('document_extractions')
          .insert({
            document_id: doc.id,
            owner_id: actor.id,
            detected_document_type: extracted.detectedDocumentType,
            summary: extracted.summary,
            extracted_fields: extracted.extractedFields,
            extracted_facts: extracted.extractedFacts,
            missing_fields: extracted.missingFields,
            inconsistencies: extracted.inconsistencies,
          })
          .select('*')
          .single();
        if (extData) {
          extRow = {
            id: extData.id,
            detectedDocumentType: extData.detected_document_type,
            summary: extData.summary,
            extractedFields: extData.extracted_fields ?? {},
            extractedFacts: extData.extracted_facts ?? [],
            missingFields: extData.missing_fields ?? [],
            inconsistencies: extData.inconsistencies ?? [],
            confirmedByCitizen: Boolean(extData.confirmed_by_citizen),
          };
        }
      }

      res.status(201).json({
        document: { id: doc.id, originalName: doc.original_name },
        extraction: extRow,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
    }
  });

  app.patch('/api/agent/forms/:submissionId', requireAuth, async (req: AuthRequest, res) => {
    const subId = String(req.params.submissionId);
    const filledData = req.body?.filledData;
    if (!filledData || typeof filledData !== 'object') {
      res.status(400).json({ error: 'Invalid form update payload.' });
      return;
    }

    const sb = req.sb!;
    const { data: sub } = await sb
      .from('form_submissions')
      .select('*')
      .eq('id', subId)
      .eq('user_id', req.profile!.id)
      .maybeSingle();

    if (!sub) {
      res.status(404).json({ error: 'Form submission not found.' });
      return;
    }

    const { data: tpl } = await sb
      .from('form_templates')
      .select('fields_schema')
      .eq('id', sub.template_id)
      .maybeSingle();

    const cleanData: Record<string, string> = {};
    for (const [k, v] of Object.entries(filledData as Record<string, unknown>)) {
      cleanData[k.slice(0, 80)] = String(v ?? '').slice(0, 4000);
    }
    const missing = tpl ? computeMissingFields((tpl.fields_schema ?? []) as FormFieldDef[], cleanData) : [];

    const { data: updated } = await sb
      .from('form_submissions')
      .update({ filled_data: cleanData, missing_fields: missing, status: 'draft' })
      .eq('id', subId)
      .select('*')
      .single();

    if (sub.task_id) {
      const { data: task } = await sb.from('ai_tasks').select('*').eq('id', sub.task_id).maybeSingle();
      if (task) {
        res.json({ submission: updated, task: await hydrateTaskSb(sb, task) });
        return;
      }
    }
    res.json({ submission: updated });
  });

  app.patch('/api/agent/tasks/:taskId/control', requireAuth, async (req: AuthRequest, res) => {
    const taskId = String(req.params.taskId);
    const action = req.body?.action;
    if (!['pause', 'resume', 'cancel'].includes(action)) {
      res.status(400).json({ error: 'Invalid task control action.' });
      return;
    }
    const sb = req.sb!;
    const statusMap: Record<string, string> = { pause: 'paused', resume: 'active', cancel: 'cancelled' };
    const { data: updated, error } = await sb
      .from('ai_tasks')
      .update({ status: statusMap[action] })
      .eq('id', taskId)
      .eq('user_id', req.profile!.id)
      .select('*')
      .maybeSingle();

    if (error || !updated) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task: await hydrateTaskSb(sb, updated) });
  });

  app.post('/api/agent/approvals/:approvalId/decision', requireAuth, async (req: AuthRequest, res) => {
    const sb = req.sb!;
    const actor = req.profile!;
    const aprId = String(req.params.approvalId);
    const parsed = ApprovalDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid approval decision.' });
      return;
    }

    const { data: apr } = await sb
      .from('action_approvals')
      .select('*')
      .eq('id', aprId)
      .maybeSingle();

    if (!apr) {
      res.status(404).json({ error: 'Permission request not found.' });
      return;
    }
    if (apr.user_id !== actor.id) {
      res.status(403).json({ error: 'Only the citizen who owns this task can approve or reject this action.' });
      return;
    }
    if (parsed.data.decision !== 'edit' && apr.status !== 'pending_approval') {
      res.status(409).json({ error: 'This approval request has already been decided.' });
      return;
    }
    if (
      parsed.data.decision === 'approve' &&
      apr.requires_extra_confirmation &&
      !parsed.data.extraConfirmed
    ) {
      res.status(400).json({
        error: 'Please check the final confirmation box before authorizing this consequential action.',
      });
      return;
    }

    try {
      if (parsed.data.decision === 'edit') {
        await sb
          .from('action_approvals')
          .update({
            title: parsed.data.edited?.title ?? apr.title,
            destination: parsed.data.edited?.destination ?? apr.destination,
            information_to_share: parsed.data.edited?.informationToShare ?? apr.information_to_share,
            version: Number(apr.version ?? 1) + 1,
            status: 'pending_approval',
            decided_at: null,
          })
          .eq('id', aprId);

        await sb.from('audit_logs').insert({
          actor_id: actor.id,
          actor_name: actor.fullName,
          actor_role: actor.role,
          entity_type: 'approval',
          entity_id: aprId,
          action: `Edited approval scope to v${Number(apr.version ?? 1) + 1}; fresh consent required`,
          details: {},
        });
      } else if (parsed.data.decision === 'reject' || parsed.data.decision === 'cancel') {
        const nextStatus = parsed.data.decision === 'reject' ? 'rejected' : 'cancelled';
        await sb
          .from('action_approvals')
          .update({
            status: nextStatus,
            citizen_note: parsed.data.note ?? null,
            decided_at: new Date().toISOString(),
          })
          .eq('id', aprId);

        await sb.from('action_execution_logs').insert({
          approval_id: aprId,
          user_id: actor.id,
          action_performed: `${nextStatus} by citizen`,
          execution_status: nextStatus,
          verified: true,
          verification_details: 'No external or internal submission was executed.',
        });

        if (parsed.data.decision === 'cancel' && apr.task_id) {
          await sb.from('ai_tasks').update({ status: 'cancelled' }).eq('id', apr.task_id);
        }
      } else {
        // Explicit approval granted
        await sb
          .from('action_approvals')
          .update({
            status: 'approved',
            citizen_note: parsed.data.note ?? null,
            decided_at: new Date().toISOString(),
          })
          .eq('id', aprId);

        if (apr.can_auto_execute && apr.form_submission_id) {
          const { data: sub } = await sb
            .from('form_submissions')
            .select('*')
            .eq('id', apr.form_submission_id)
            .maybeSingle();

          if (sub && sub.status === 'submitted' && sub.reference_number) {
            await sb.from('action_execution_logs').insert({
              approval_id: aprId,
              user_id: actor.id,
              action_performed: 'Prevented duplicate submission',
              execution_status: 'executed_internal',
              verified: true,
              verification_details: `Already submitted with reference ${sub.reference_number}.`,
            });
          } else if (sub) {
            const { data: tpl } = await sb
              .from('form_templates')
              .select('*')
              .eq('id', sub.template_id)
              .maybeSingle();

            if (tpl?.api_connected) {
              const { data: generatedId } = await sb.rpc('generate_next_grievance_id');
              const newId =
                typeof generatedId === 'string' && generatedId
                  ? generatedId
                  : `AP-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;

              const data = (sub.filled_data ?? {}) as Record<string, string>;
              const category = sanitizeGrievanceCategory(data.category || tpl.category);
              const dept = await matchDepartmentByCategorySb(sb, category);
              const coords = lookupDistrictCoords(data.district);
              const title = data.issueTitle || `${tpl.title} (${actor.fullName})`;
              const descText =
                data.detailedDescription ||
                Object.entries(data)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join('\n');

              await sb.from('grievances').insert({
                id: newId,
                citizen_id: actor.id,
                department_id: dept?.id ?? null,
                title: title.slice(0, 180),
                description: descText.slice(0, 6000),
                category,
                district: data.district || null,
                locality: data.wardOrLocality || null,
                latitude: coords?.lat ?? null,
                longitude: coords?.lng ?? null,
                priority: 'Normal',
                status: 'Submitted',
                input_mode: 'voice',
                language: actor.preferredLanguage || 'english',
                sla_due_at: new Date(Date.now() + (dept?.sla_hours ?? 72) * 3600 * 1000).toISOString(),
              });

              await sb.from('case_updates').insert({
                grievance_id: newId,
                actor_id: actor.id,
                actor_role: actor.role,
                actor_name: actor.fullName,
                status: 'Submitted',
                official_remarks: 'Submitted via PrajaSetu AI Voice Agent after explicit citizen approval.',
                is_public_to_citizen: true,
              });

              await sb
                .from('form_submissions')
                .update({
                  status: 'submitted',
                  grievance_id: newId,
                  reference_number: newId,
                })
                .eq('id', sub.id);

              await sb.from('action_execution_logs').insert({
                approval_id: aprId,
                user_id: actor.id,
                action_performed: `Submitted grievance ${newId} to PrajaSetu Government Portal`,
                execution_status: 'executed_internal',
                verified: true,
                verification_details: `Confirmed saved in Supabase database with official grievance ID ${newId}.`,
              });

              if (apr.task_id) {
                await sb
                  .from('ai_tasks')
                  .update({
                    grievance_id: newId,
                    current_stage: 'Completed',
                    status: 'completed',
                  })
                  .eq('id', apr.task_id);
                await sb
                  .from('task_steps')
                  .update({ status: 'completed', completed_at: new Date().toISOString() })
                  .eq('task_id', apr.task_id);
              }

              if (isAiConfigured()) {
                void runAndPersistGrievanceAnalysisSb(sb, actor, newId).catch((e) =>
                  console.warn('[agent] background AI analysis failed:', e)
                );
              }
            }
          }
        } else {
          if (apr.form_submission_id) {
            await sb
              .from('form_submissions')
              .update({ status: 'manual_guided' })
              .eq('id', apr.form_submission_id);
          }
          await sb.from('action_execution_logs').insert({
            approval_id: aprId,
            user_id: actor.id,
            action_performed: 'Prepared approved draft package for manual external filing',
            execution_status: 'manual_submission_guided',
            verified: true,
            verification_details:
              'External official portal API is not connected. Citizen must file directly using the prepared draft and listed steps.',
          });
          if (apr.task_id) {
            await sb
              .from('ai_tasks')
              .update({ current_stage: 'Completed', status: 'completed' })
              .eq('id', apr.task_id);
          }
        }
      }

      const hydratedTask = apr.task_id
        ? await (async () => {
            const { data: tRow } = await sb
              .from('ai_tasks')
              .select('*')
              .eq('id', apr.task_id)
              .maybeSingle();
            return tRow ? hydrateTaskSb(sb, tRow) : null;
          })()
        : null;

      res.json({ ok: true, task: hydratedTask });
    } catch (err) {
      console.error('[POST /api/agent/approvals/:id/decision]', err);
      res.status(500).json({ error: 'Could not process approval decision.' });
    }
  });

  /* ---------------- Universal Read-Only Form Catalog & Stateless Voice Agent ---------------- */
  app.get('/api/forms/public-templates', (_req, res) => {
    res.json({
      templates: DEFAULT_FORM_TEMPLATES.map((tpl, idx) => ({
        id: idx + 1,
        ...tpl,
      })),
    });
  });

  app.post('/api/agent/public-turn', async (req, res) => {
    const PublicAgentTurnSchema = z.object({
      userMessage: z.string().trim().min(1).max(4000),
      language: z.enum(['auto', 'telugu', 'tenglish', 'english']).default('english'),
      autoDetect: z.boolean().optional().default(true),
      history: z
        .array(
          z.object({
            sender: z.enum(['user', 'ai']),
            text: z.string().max(4000),
          })
        )
        .max(24)
        .optional()
        .default([]),
      activeFormCode: z.string().max(80).optional().nullable(),
      filledData: z.record(z.string(), z.string().max(4000)).optional().default({}),
      documentExtractions: z
        .array(
          z.object({
            type: z.string().max(120),
            summary: z.string().max(1000),
            fields: z.record(z.string(), z.string().max(500)).default({}),
          })
        )
        .max(8)
        .optional()
        .default([]),
      currentStage: z.string().max(80).optional().default('Understanding Request'),
    });

    const parsed = PublicAgentTurnSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid voice agent message.' });
      return;
    }

    if (!isAiConfigured()) {
      res.status(503).json({
        error: 'AI service is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets to enable the Voice AI Agent.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    try {
      const templates = DEFAULT_FORM_TEMPLATES.map((t) => ({
        code: t.code,
        title: t.title,
        category: t.category,
        eligibilityNotes: t.eligibilityNotes,
        apiConnected: t.apiConnected,
        officialPortalUrl: t.officialPortalUrl,
        fieldsSchema: t.fieldsSchema,
      }));
      const activeTpl = parsed.data.activeFormCode
        ? templates.find((t) => t.code === parsed.data.activeFormCode) ?? null
        : null;

      const turn = await runCitizenAgentTurn({
        userMessage: parsed.data.userMessage,
        language: parsed.data.language,
        autoDetect: parsed.data.autoDetect,
        history: parsed.data.history,
        templates,
        activeForm: activeTpl
          ? {
              code: activeTpl.code,
              title: activeTpl.title,
              filledData: parsed.data.filledData,
              fieldsSchema: activeTpl.fieldsSchema,
              apiConnected: activeTpl.apiConnected,
              officialPortalUrl: activeTpl.officialPortalUrl,
            }
          : null,
        documentExtractions: parsed.data.documentExtractions,
        currentStage: parsed.data.currentStage,
      });

      res.json({ turn });
    } catch (error) {
      console.error('[POST /api/agent/public-turn]', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/agent/public-extract-document', async (req, res) => {
    const parsed = UploadDocSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document payload.' });
      return;
    }

    if (!isAiConfigured()) {
      res.status(503).json({
        error: 'AI service is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets to extract documents.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    try {
      const { mimeType, buffer } = parseValidatedUpload(parsed.data.dataUrl);
      const extracted = await extractUploadedDocument({
        mimeType,
        buffer,
        originalName: parsed.data.name,
        contextHint: parsed.data.documentType,
      });

      res.json({
        extraction: {
          id: Date.now(),
          ...extracted,
          confirmedByCitizen: false,
        },
      });
    } catch (error) {
      console.error('[POST /api/agent/public-extract-document]', error);
      if (error instanceof Error && error.message.includes('File')) {
        res.status(400).json({ error: error.message });
        return;
      }
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  /* ---------------- Bilingual Speech-to-Text & Text-to-Speech ---------------- */
  app.post('/api/speech/transcribe', async (req, res) => {
    const SpeechTranscribeSchema = z.object({
      audioBase64: z.string().min(24, 'Recorded audio is too short.').max(8_500_000, 'Audio recording exceeds 6 MB limit.'),
      mimeType: z
        .string()
        .min(5)
        .max(100)
        .refine(
          (val) => /^audio\/(webm|ogg|wav|x-wav|wave|mp4|m4a|x-m4a|mpeg|mp3|aac|opus)(\s*;.*)?$/i.test(val.trim()),
          { message: 'Unsupported audio format for speech transcription.' }
        ),
      hintLanguage: z.enum(['auto', 'telugu', 'tenglish', 'english']).optional().default('auto'),
    });

    const parsed = SpeechTranscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid speech audio payload.' });
      return;
    }

    if (!isAiConfigured()) {
      res.status(503).json({
        error: 'Speech recognition service is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    try {
      const cleanBase64 = parsed.data.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
      if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64) || cleanBase64.length < 24) {
        res.status(400).json({ error: 'Invalid base64 audio payload.' });
        return;
      }
      const result = await transcribeAndDetectSpeech({
        audioBase64: cleanBase64,
        mimeType: parsed.data.mimeType,
        hintLanguage: parsed.data.hintLanguage,
      });
      if (result.noSpeech) {
        res.json({
          ...result,
          message:
            'No clear speech was detected in the recording. Please speak closer to the microphone and try again.',
        });
        return;
      }
      res.json(result);
    } catch (error) {
      console.error('[POST /api/speech/transcribe]', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/speech/tts', async (req, res) => {
    const SpeechTtsSchema = z.object({
      text: z.string().trim().min(1, 'Text is required for speech output.').max(1500),
      language: z.enum(['telugu', 'tenglish', 'english']).optional().default('english'),
      voice: z.string().trim().min(2).max(40).optional(),
    });

    const parsed = SpeechTtsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid TTS request payload.' });
      return;
    }

    if (!isAiConfigured()) {
      res.status(503).json({
        error: 'Voice synthesis service is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    try {
      const result = await synthesizeSpeechWav(parsed.data);
      res.json(result);
    } catch (error) {
      console.error('[POST /api/speech/tts]', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  /* ---------------- Preserved Stateless Legal & Analytics Workflows ---------------- */
  app.post('/api/civic/analyze', async (req, res) => {
    const parsed = CivicRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid complaint payload.' });
      return;
    }
    try {
      const result = await runCivicGrievanceWorkflow({
        text: parsed.data.text,
        language: parsed.data.language,
        imageDataUrl: parsed.data.imageDataUrl,
        existingIds: parsed.data.existingIds,
        location: parsed.data.location,
      });
      res.json(result);
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/legal/analyze', async (req, res) => {
    const parsed = LegalRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid legal query.' });
      return;
    }
    try {
      const result = await runLegalFirstAidWorkflow({
        text: parsed.data.text,
        language: parsed.data.language,
      });
      res.json(result);
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/analytics/insights', async (req, res) => {
    const parsed = AnalyticsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid analytics payload.' });
      return;
    }
    try {
      const result = await runRepresentativeAnalyticsWorkflow({
        tickets: parsed.data.tickets as unknown as Ticket[],
        budgetSectors: parsed.data.budgetSectors as unknown as BudgetSector[],
      });
      res.json(result);
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    const e = err as { type?: string };
    if (e?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Uploaded file is too large (max 6 MB).' });
      return;
    }
    if (e?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON body.' });
      return;
    }
    next(err);
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PrajaSetu AI unified server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PrajaSetu AI server:', err);
  process.exit(1);
});
