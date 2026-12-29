import { z } from 'zod';
import {
  CORE_SYSTEM_INSTRUCTION,
  GEMINI_MODEL,
  getGeminiClient,
  stripCodeFences,
  withRetry,
} from './gemini.ts';
import type {
  AnalyticsInsightsResponse,
  BudgetSector,
  CalculatedInsights,
  CitizenLocation,
  CivicAnalysisResponse,
  Department,
  LanguageMode,
  LegalAnalysisResponse,
  Ticket,
} from '../src/types.ts';

const VALID_DEPARTMENTS: readonly Department[] = [
  'Water Supply',
  'Energy',
  'Roads and Buildings',
  'Sanitation',
  'Municipal Administration',
  'Home / Police',
  'Other Local Authorities',
] as const;

function normalizeDepartment(raw: string): Department {
  const s = raw.toLowerCase();
  if (s.includes('water') || s.includes('pipeline') || s.includes('tap')) return 'Water Supply';
  if (s.includes('energy') || s.includes('electric') || s.includes('street') && s.includes('light') || s.includes('power') || s.includes('wire')) {
    return 'Energy';
  }
  if (s.includes('road') || s.includes('building') || s.includes('pothole') || s.includes('highway') || s.includes('bridge')) {
    return 'Roads and Buildings';
  }
  if (s.includes('sanitation') || s.includes('garbage') || s.includes('waste') || s.includes('clean')) {
    return 'Sanitation';
  }
  if (s.includes('municipal') || s.includes('drain') || s.includes('sewer') || s.includes('gvmc') || s.includes('civic')) {
    return 'Municipal Administration';
  }
  if (s.includes('police') || s.includes('home') || s.includes('crime') || s.includes('traffic')) {
    return 'Home / Police';
  }
  const exact = VALID_DEPARTMENTS.find((d) => d.toLowerCase() === s);
  return exact ?? 'Other Local Authorities';
}

function resolveWard(selectedWard?: string, modelWard?: string): string {
  const userWard = selectedWard?.trim();
  if (userWard) return userWard;
  const parsedWard = modelWard?.trim();
  if (parsedWard && parsedWard.toLowerCase() !== 'not specified' && parsedWard.toLowerCase() !== 'unknown') {
    return parsedWard;
  }
  return 'Not specified';
}

function resolveLocationLabel(selectedLocality?: string, modelLocation?: string): string {
  const userLoc = selectedLocality?.trim();
  if (userLoc) return userLoc;
  const parsedLoc = modelLocation?.trim();
  if (parsedLoc && parsedLoc.length > 0 && parsedLoc.toLowerCase() !== 'unknown') {
    return parsedLoc;
  }
  return 'Not specified';
}

let ticketSequenceFloor = 1008;

export function generateUniqueTicketId(existingIds: Set<string>): string {
  let maxNum = ticketSequenceFloor;
  for (const id of existingIds) {
    const match = /^AP-2026-(\d+)$/.exec(id.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  let candidateNum = maxNum + 1;
  let candidate = `AP-2026-${candidateNum}`;
  while (existingIds.has(candidate)) {
    candidateNum += 1;
    candidate = `AP-2026-${candidateNum}`;
  }
  ticketSequenceFloor = candidateNum;
  existingIds.add(candidate);
  return candidate;
}

const CivicIssueSchema = z.object({
  category: z.string().min(1),
  department: z.string().min(1),
  description: z.string().min(1),
  location: z.string().min(1),
  ward: z.string().optional(),
  priority: z.enum(['Critical', 'High', 'Normal']),
  priority_reason: z.string().min(1),
});

const CivicRawResponseSchema = z.object({
  intent: z.string().min(1),
  detected_language: z.enum(['telugu', 'tenglish', 'english']),
  display_text: z.string().min(1),
  spoken_reply: z.string().min(1),
  issues: z.array(CivicIssueSchema).min(1),
});

const LegalRawResponseSchema = z.object({
  intent: z.string().min(1),
  detected_language: z.enum(['telugu', 'tenglish', 'english']),
  category: z.string().min(1),
  summary: z.string().min(1),
  urgency: z.enum(['Critical', 'High', 'Normal']),
  immediate_safety_concerns: z.string(),
  relevant_authority: z.string().min(1),
  evidence_to_preserve: z.array(z.string().min(1)).min(1),
  missing_information: z.array(z.string()),
  display_text: z.string().min(1),
  spoken_reply: z.string().min(1),
  action_checklist: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
  english_draft: z.string().min(20),
  telugu_draft: z.string().min(20),
});

const AnalyticsRawResponseSchema = z.object({
  executive_summary: z.string().min(10),
  constituency_recommendations: z.array(z.string().min(5)).min(2).max(5),
  budget_correlation_notes: z.array(z.string().min(5)).min(2).max(4),
});

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  return { mimeType, base64: match[2] };
}

/**
 * Coordinates:
 * - Agent 1: Language Understanding Agent
 * - Agent 2: Civic Grievance Agent (splitting, department routing, urgency)
 * - Agent 5: Response Generation Agent (display_text + spoken_reply)
 * Followed by deterministic backend ticket ID generation and schema validation.
 */
export async function runCivicGrievanceWorkflow(params: {
  text: string;
  language: LanguageMode;
  imageDataUrl?: string;
  existingIds?: string[];
  location?: CitizenLocation;
}): Promise<CivicAnalysisResponse> {
  const { text, language, imageDataUrl, existingIds = [], location } = params;
  const ai = getGeminiClient();

  const languageDirective =
    language === 'telugu'
      ? 'Selected UI language: Telugu. Write display_text in natural Telugu script. Write spoken_reply in natural Telugu script (2-3 short sentences).'
      : language === 'tenglish'
        ? 'Selected UI language: Tenglish. Write display_text in natural conversational Tenglish (Romanized Telugu mixed with English). Write spoken_reply in natural Telugu script (2-3 short sentences) so Telugu browser TTS pronounces it clearly.'
        : 'Selected UI language: English. Write display_text in clear Indian English. Write spoken_reply in clear Indian English (2-3 short sentences).';

  const selectedLocationLines = [
    location?.district?.trim() ? `District: ${location.district.trim()}` : null,
    location?.constituency?.trim() ? `Constituency: ${location.constituency.trim()}` : null,
    location?.ward?.trim() ? `Ward: ${location.ward.trim()}` : null,
    location?.locality?.trim() ? `Locality: ${location.locality.trim()}` : null,
  ].filter(Boolean);

  const locationContextBlock =
    selectedLocationLines.length > 0
      ? `Citizen-selected location:\n${selectedLocationLines.join('\n')}`
      : 'Citizen-selected location: None provided. Use a location name ONLY if explicitly mentioned in the complaint statement; otherwise return "Not specified".';

  const prompt = `Execute the coordinated PrajaSetu AI civic workflow:
1. [Agent 1 - Language Understanding]: Detect the citizen's language (telugu, tenglish, or english) and understand their statement in the context of Andhra Pradesh civic services.
2. [Agent 2 - Civic Grievance]: Detect EVERY distinct civic issue in the text (and visible in the attached image if provided). If multiple issues are mentioned (e.g. a leaking water pipe AND a broken streetlight, or garbage AND blocked drainage), split them into separate entries in the "issues" array!
   - Use ONLY these exact department names: "Water Supply", "Energy", "Roads and Buildings", "Sanitation", "Municipal Administration", "Home / Police", "Other Local Authorities".
   - Assign priority using strict safety rules:
     * "Critical": live electrical wires, immediate danger to life, major flooding, dangerous structural failures, severe road hazards actively causing accidents.
     * "High": major water leakage, blocked drainage creating health risks, significant road damage, large-scale sanitation problems.
     * "Normal": routine streetlight maintenance, minor repairs, general maintenance.
   - Never downgrade potential life-threatening or accident-causing complaints.
   - LOCATION RULE: Use location names ONLY when supplied by the citizen (either in the selected location block below or explicitly stated in the complaint text). Never assume or invent any city, district, constituency, ward, or landmark. If no location or ward is supplied, set "location" and "ward" to "Not specified".
   - Provide a clear concise English description and priority_reason for administrative clarity.
3. [Agent 5 - Response Generation]: Produce warm, helpful display_text and spoken_reply confirming how many issues were identified and clearly stating they are registered in the PrajaSetu demo platform (never claim they reached an official government office). Do NOT generate ticket IDs.

${languageDirective}

${locationContextBlock}

Citizen statement:
"""
${text.trim() || '(Citizen attached a photo without accompanying text. Analyze only what is clearly visible in the photo.)'}
"""`;

  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
  > = [];

  if (imageDataUrl) {
    const parsed = parseDataUrl(imageDataUrl);
    if (!parsed) {
      const err = new Error('Unsupported image format. Please upload a JPEG, PNG, or WebP photo.') as Error & {
        status?: number;
      };
      err.status = 400;
      throw err;
    }
    inputBlocks.push({
      type: 'image',
      mime_type: parsed.mimeType,
      data: parsed.base64,
    });
  }
  inputBlocks.push({ type: 'text', text: prompt });

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: inputBlocks.length === 1 ? prompt : inputBlocks,
      system_instruction: CORE_SYSTEM_INSTRUCTION,
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            intent: { type: 'string', description: 'Must be civic_grievance' },
            detected_language: {
              type: 'string',
              enum: ['telugu', 'tenglish', 'english'],
            },
            display_text: { type: 'string' },
            spoken_reply: { type: 'string' },
            issues: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: { type: 'string' },
                  department: {
                    type: 'string',
                    enum: [...VALID_DEPARTMENTS],
                  },
                  description: { type: 'string' },
                  location: { type: 'string' },
                  ward: { type: 'string' },
                  priority: {
                    type: 'string',
                    enum: ['Critical', 'High', 'Normal'],
                  },
                  priority_reason: { type: 'string' },
                },
                required: ['category', 'department', 'description', 'location', 'priority', 'priority_reason'],
              },
            },
          },
          required: ['intent', 'detected_language', 'display_text', 'spoken_reply', 'issues'],
        },
      },
    })
  );

  const rawText = stripCodeFences(interaction.output_text ?? '');
  if (!rawText) {
    throw new Error('AI returned an empty response.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error('AI returned malformed JSON.');
  }

  const validated = CivicRawResponseSchema.parse(parsedJson);
  const idSet = new Set<string>(existingIds);
  const nowIso = new Date().toISOString();

  const normalizedIssues = validated.issues.map((issue) => ({
    ...issue,
    department: normalizeDepartment(issue.department),
    location: resolveLocationLabel(location?.locality, issue.location),
    ward: resolveWard(location?.ward, issue.ward),
  }));

  const tickets: Ticket[] = normalizedIssues.map((issue) => ({
    id: generateUniqueTicketId(idSet),
    originalComplaint: text.trim() || 'Photo-only civic report',
    description: issue.description.trim(),
    category: issue.category.trim().toLowerCase().replace(/\s+/g, '_'),
    department: issue.department,
    district: location?.district?.trim() || undefined,
    constituency: location?.constituency?.trim() || undefined,
    ward: issue.ward,
    location: issue.location,
    priority: issue.priority,
    priorityReason: issue.priority_reason.trim(),
    createdAt: nowIso,
    status: 'Pending',
    photoDataUrl: imageDataUrl,
    isDemo: false,
    statusHistory: [
      {
        status: 'Pending',
        timestamp: nowIso,
        note: 'Registered in PrajaSetu demo platform via Citizen Voice Portal.',
      },
    ],
  }));

  return {
    intent: 'civic_grievance',
    detected_language: validated.detected_language,
    display_text: validated.display_text,
    spoken_reply: validated.spoken_reply,
    issues: normalizedIssues,
    tickets,
    agent_steps: [
      'Language Understanding Agent',
      'Civic Grievance Agent',
      'Response Generation Agent',
    ],
  };
}

/**
 * Coordinates:
 * - Agent 1: Language Understanding Agent
 * - Agent 3: Legal First-Aid Agent
 * - Agent 5: Response Generation Agent
 */
export async function runLegalFirstAidWorkflow(params: {
  text: string;
  language: LanguageMode;
}): Promise<LegalAnalysisResponse> {
  const { text, language } = params;
  const ai = getGeminiClient();

  const languageDirective =
    language === 'telugu'
      ? 'Selected UI language: Telugu. Write display_text in natural Telugu script. Write spoken_reply in natural Telugu script (2-3 short sentences).'
      : language === 'tenglish'
        ? 'Selected UI language: Tenglish. Write display_text in natural conversational Tenglish. Write spoken_reply in natural Telugu script (2-3 short sentences) for clear TTS pronunciation.'
        : 'Selected UI language: English. Write display_text in clear Indian English. Write spoken_reply in clear Indian English (2-3 short sentences).';

  const prompt = `Execute the coordinated PrajaSetu AI legal first-aid workflow:
1. [Agent 1 - Language Understanding]: Detect the citizen's language (telugu, tenglish, or english) and understand what happened without requiring legal jargon.
2. [Agent 3 - Legal First-Aid]:
   - Classify into one of these categories: Illegal Land Occupancy, Cybercrime, Fake Job Offers, Digital Arrest Scams, UPI and Banking Fraud, Loan App Harassment, Social Crimes, Unpaid Daily Wages, Small-Shop Contract Defaults, Property and Civil Disputes, Other Legal Issues.
   - Provide a short plain-language summary.
   - Determine urgency: "Critical" (immediate danger, active threat, coercion, ongoing fraud right now), "High" (financial fraud, land encroachment, unpaid wages, harassment), or "Normal" (routine civil consultation).
   - State immediate_safety_concerns (or "No immediate physical threat described; stay calm and avoid confrontation." if none).
   - Identify relevant_authority (e.g., National Cyber Crime Reporting Portal & 1930 helpline, Revenue Authority / Tahsildar & Local Police, Labour Department & DLSA).
   - List practical evidence_to_preserve.
   - List important missing_information the citizen should gather before filing.
   - Produce EXACTLY 3 numbered-style practical steps in action_checklist (plain strings without leading numbers; the UI numbers them 1, 2, 3). For cyber financial fraud, always mention 1930 and https://cybercrime.gov.in.
   - Generate TWO complete, formal, ready-to-edit complaint drafts:
     a) english_draft: Must include To, Date, Subject, formal salutation, introduction, description of incident (only facts supplied), amounts/dates where supplied (else bracketed placeholders like [Date of Incident], [Your Full Name], [Your Address], [Phone Number], [Transaction ID / Reference]), supporting evidence list, requested action, and closing statement with signature line.
     b) telugu_draft: Formal Telugu complaint with identical structure (సంబంధిత అధికారికి, తేదీ, విషయం, గౌరవనీయులైన సార్/మేడమ్, సంఘటన వివరాలు, రుజువులు, అభ్యర్థన, ఇట్లు). Use editable placeholders like [మీ పూర్తి పేరు], [చిరునామా], [ఫోన్ నంబర్], [తేదీ].
   - NEVER invent names, dates, phone numbers, transaction IDs, legal sections, or guarantee outcomes.
3. [Agent 5 - Response Generation]: Produce empathetic, clear display_text and spoken_reply (2-3 short sentences).

${languageDirective}

Citizen's description:
"""
${text.trim()}
"""`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: CORE_SYSTEM_INSTRUCTION,
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            intent: { type: 'string' },
            detected_language: {
              type: 'string',
              enum: ['telugu', 'tenglish', 'english'],
            },
            category: { type: 'string' },
            summary: { type: 'string' },
            urgency: {
              type: 'string',
              enum: ['Critical', 'High', 'Normal'],
            },
            immediate_safety_concerns: { type: 'string' },
            relevant_authority: { type: 'string' },
            evidence_to_preserve: {
              type: 'array',
              items: { type: 'string' },
            },
            missing_information: {
              type: 'array',
              items: { type: 'string' },
            },
            display_text: { type: 'string' },
            spoken_reply: { type: 'string' },
            action_checklist: {
              type: 'array',
              items: { type: 'string' },
              minItems: 3,
              maxItems: 3,
            },
            english_draft: { type: 'string' },
            telugu_draft: { type: 'string' },
          },
          required: [
            'intent',
            'detected_language',
            'category',
            'summary',
            'urgency',
            'immediate_safety_concerns',
            'relevant_authority',
            'evidence_to_preserve',
            'missing_information',
            'display_text',
            'spoken_reply',
            'action_checklist',
            'english_draft',
            'telugu_draft',
          ],
        },
      },
    })
  );

  const rawText = stripCodeFences(interaction.output_text ?? '');
  if (!rawText) {
    throw new Error('AI returned an empty response.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error('AI returned malformed JSON.');
  }

  // Ensure action_checklist has exactly 3 entries if model returned slightly more
  if (
    parsedJson &&
    typeof parsedJson === 'object' &&
    Array.isArray((parsedJson as { action_checklist?: unknown[] }).action_checklist)
  ) {
    const list = (parsedJson as { action_checklist: string[] }).action_checklist.filter(
      (item) => typeof item === 'string' && item.trim().length > 0
    );
    if (list.length > 3) {
      (parsedJson as { action_checklist: string[] }).action_checklist = list.slice(0, 3);
    }
  }

  const validated = LegalRawResponseSchema.parse(parsedJson);
  return {
    ...validated,
    intent: 'legal_first_aid',
  };
}

export function computeDeterministicInsights(tickets: Ticket[]): CalculatedInsights {
  const totalTickets = tickets.length;
  const resolvedCount = tickets.filter((t) => t.status === 'Resolved').length;
  const unresolved = tickets.filter((t) => t.status !== 'Resolved');
  const unresolvedCount = unresolved.length;
  const criticalUnresolvedCount = unresolved.filter((t) => t.priority === 'Critical').length;
  const highUnresolvedCount = unresolved.filter((t) => t.priority === 'High').length;
  const resolutionRate = totalTickets > 0 ? Math.round((resolvedCount / totalTickets) * 100) : 0;

  const wardCounts = new Map<string, number>();
  const deptCounts = new Map<string, { count: number; unresolved: number }>();
  const catCounts = new Map<string, number>();

  for (const t of tickets) {
    wardCounts.set(t.ward, (wardCounts.get(t.ward) ?? 0) + 1);
    const dept = deptCounts.get(t.department) ?? { count: 0, unresolved: 0 };
    dept.count += 1;
    if (t.status !== 'Resolved') dept.unresolved += 1;
    deptCounts.set(t.department, dept);
    const catLabel = t.category.replace(/_/g, ' ');
    catCounts.set(catLabel, (catCounts.get(catLabel) ?? 0) + 1);
  }

  const wardBreakdown = [...wardCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const departmentBreakdown = [...deptCounts.entries()]
    .map(([name, v]) => ({ name, count: v.count, unresolved: v.unresolved }))
    .sort((a, b) => b.count - a.count);

  const categoryBreakdown = [...catCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  return {
    totalTickets,
    unresolvedCount,
    criticalUnresolvedCount,
    highUnresolvedCount,
    resolvedCount,
    resolutionRate,
    topWard: wardBreakdown[0] ?? { name: 'None', count: 0 },
    topDepartment: departmentBreakdown[0] ?? { name: 'None', count: 0 },
    topCategory: categoryBreakdown[0] ?? { name: 'None', count: 0 },
    wardBreakdown,
    departmentBreakdown,
  };
}

/**
 * Coordinates Agent 4: Representative Analytics Agent.
 * Deterministic statistics are calculated in TypeScript; Gemini provides grounded recommendations only.
 */
export async function runRepresentativeAnalyticsWorkflow(params: {
  tickets: Ticket[];
  budgetSectors: BudgetSector[];
}): Promise<AnalyticsInsightsResponse> {
  const { tickets, budgetSectors } = params;
  const calculated = computeDeterministicInsights(tickets);
  const ai = getGeminiClient();

  const sectorStats = budgetSectors.map((sector) => {
    const related = tickets.filter((t) => sector.departments.includes(t.department));
    const unresolved = related.filter((t) => t.status !== 'Resolved').length;
    const remainingLakhs = sector.allocatedLakhs - sector.utilizedLakhs;
    const utilizationPct = Math.round((sector.utilizedLakhs / sector.allocatedLakhs) * 100);
    return {
      sector: sector.name,
      allocatedLakhs: sector.allocatedLakhs,
      utilizedLakhs: sector.utilizedLakhs,
      remainingLakhs,
      utilizationPct,
      totalComplaints: related.length,
      unresolvedComplaints: unresolved,
    };
  });

  const criticalTickets = tickets
    .filter((t) => t.priority === 'Critical' && t.status !== 'Resolved')
    .map((t) => ({ id: t.id, ward: t.ward, location: t.location, department: t.department, description: t.description }));

  const prompt = `Execute [Agent 4 - Representative Analytics Agent] for constituency-wide complaint management in Andhra Pradesh.
Analyze ONLY the exact calculated ticket counts and generic illustrative 2026-27 constituency budget data supplied below. Do NOT invent any additional numbers, districts, constituencies, wards, or complaints.
Never imply that AI can authorize government spending or that a complaint automatically triggers fund allocation.

Calculated ticket statistics:
${JSON.stringify(calculated, null, 2)}

Unresolved Critical tickets:
${JSON.stringify(criticalTickets, null, 2)}

Generic illustrative 2026-27 Constituency Budget Sectors (in Lakhs INR, mock demo data) & linked complaints:
${JSON.stringify(sectorStats, null, 2)}

Return:
- executive_summary: 2 concise sentences summarizing the current grievance load and top priority.
- constituency_recommendations: 3 actionable, grounded inspection or coordination recommendations for the representative (referencing exact wards/departments from the data).
- budget_correlation_notes: 3 concise observations comparing complaint concentrations with the illustrative sector allocations and remaining balances.`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: CORE_SYSTEM_INSTRUCTION,
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            executive_summary: { type: 'string' },
            constituency_recommendations: {
              type: 'array',
              items: { type: 'string' },
            },
            budget_correlation_notes: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['executive_summary', 'constituency_recommendations', 'budget_correlation_notes'],
        },
      },
    })
  );

  const rawText = stripCodeFences(interaction.output_text ?? '');
  if (!rawText) {
    throw new Error('AI returned an empty analytics response.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error('AI returned malformed analytics JSON.');
  }

  const validated = AnalyticsRawResponseSchema.parse(parsedJson);
  return {
    calculated,
    executive_summary: validated.executive_summary,
    constituency_recommendations: validated.constituency_recommendations,
    budget_correlation_notes: validated.budget_correlation_notes,
  };
}
