import { z } from 'zod';
import {
  AUDIO_TRANSCRIBE_MODEL,
  AUDIO_TTS_MODEL,
  CORE_SYSTEM_INSTRUCTION,
  GEMINI_MODEL,
  getAudioGeminiClient,
  getGeminiClient,
  stripCodeFences,
  withRetry,
} from './gemini.ts';
import { GRIEVANCE_CATEGORIES, sanitizeGrievanceCategory } from './catalog.ts';
import type { FormFieldDef } from '../src/db/schema.ts';

function extractSafeUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/* ================= 1. Document Intelligence ================= */
const DocExtractionSchema = z.object({
  detected_document_type: z.string().min(1),
  summary: z.string().min(1),
  extracted_fields: z.array(z.object({ key: z.string(), value: z.string() })).max(20),
  extracted_facts: z.array(z.string()).max(15),
  missing_fields: z.array(z.string()).max(10),
  inconsistencies: z.array(z.string()).max(8),
});

export async function extractUploadedDocument(params: {
  mimeType: string;
  buffer: Buffer;
  originalName: string;
  contextHint?: string;
}): Promise<{
  detectedDocumentType: string;
  summary: string;
  extractedFields: Record<string, string>;
  extractedFacts: string[];
  missingFields: string[];
  inconsistencies: string[];
}> {
  const ai = getGeminiClient();
  const base64 = params.buffer.toString('base64');
  const isPdf = params.mimeType === 'application/pdf';

  const mediaBlock = isPdf
    ? { type: 'document' as const, mime_type: 'application/pdf', data: base64 }
    : { type: 'image' as const, mime_type: params.mimeType, data: base64 };

  const prompt = `Inspect this uploaded ${isPdf ? 'PDF document' : 'image/photograph'} named "${params.originalName}".
Context: ${params.contextHint || 'Citizen grievance or government service application.'}
Extract ONLY genuinely visible or legible information. Do NOT guess or fabricate missing details.
Identify:
- detected_document_type (e.g., Identity Proof, Address Proof, Income Certificate, Educational Certificate, Rental Agreement, Infrastructure Photo, Receipt, Unknown)
- summary (plain-language 1-2 sentences)
- extracted_fields (key-value pairs such as Name, Date, Amount, ReferenceNumber, District, Address, etc. ONLY if legible)
- extracted_facts (concise factual bullets)
- missing_fields (important unreadable or absent items relevant to this document type)
- inconsistencies (any visible mismatch, expired date, smudged text, or warning requiring citizen confirmation)`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: [mediaBlock, { type: 'text', text: prompt }],
      system_instruction: CORE_SYSTEM_INSTRUCTION,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detected_document_type: { type: 'string' },
            summary: { type: 'string' },
            extracted_fields: {
              type: 'array',
              items: {
                type: 'object',
                properties: { key: { type: 'string' }, value: { type: 'string' } },
                required: ['key', 'value'],
              },
            },
            extracted_facts: { type: 'array', items: { type: 'string' } },
            missing_fields: { type: 'array', items: { type: 'string' } },
            inconsistencies: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'detected_document_type',
            'summary',
            'extracted_fields',
            'extracted_facts',
            'missing_fields',
            'inconsistencies',
          ],
        },
      },
    })
  );

  const raw = stripCodeFences(interaction.output_text ?? '');
  if (!raw) throw new Error('Empty AI document extraction response.');
  const parsed = DocExtractionSchema.parse(JSON.parse(raw));
  const fieldMap: Record<string, string> = {};
  for (const pair of parsed.extracted_fields) {
    if (pair.key.trim() && pair.value.trim()) {
      fieldMap[pair.key.trim()] = pair.value.trim();
    }
  }
  return {
    detectedDocumentType: parsed.detected_document_type,
    summary: parsed.summary,
    extractedFields: fieldMap,
    extractedFacts: parsed.extracted_facts,
    missingFields: parsed.missing_fields,
    inconsistencies: parsed.inconsistencies,
  };
}

/* ================= 2. Dual Citizen + Government Grievance Analysis ================= */
const DualAnalysisSchema = z.object({
  detected_language: z.enum(['telugu', 'tenglish', 'english']),
  problem_summary: z.string().min(1),
  recommended_category: z.string().min(1),
  recommended_subcategory: z.string().optional().default(''),
  recommended_department_name: z.string().min(1),
  recommended_priority: z.enum(['Critical', 'High', 'Normal']),
  priority_reason: z.string().min(1),
  confidence: z.enum(['high', 'medium', 'low']),
  confidence_explanation: z.string().min(1),
  relevant_authority: z.string().min(1),
  applicable_procedures: z.array(z.string()).max(8),
  legal_or_policy_notes: z.string(),
  required_documents: z.array(z.string()).max(10),
  missing_questions: z
    .array(z.object({ question: z.string(), importance: z.enum(['required', 'helpful']) }))
    .max(6),
  solution_steps: z
    .array(z.object({ title: z.string(), description: z.string(), authority: z.string().optional() }))
    .min(2)
    .max(8),
  english_draft: z.string().min(10),
  telugu_draft: z.string().min(10),
  official_response_draft: z.string().min(10),
  suggested_admin_actions: z.array(z.string()).max(6),
  duplicate_grievance_ids: z.array(z.string()).max(8).optional().default([]),
  needs_professional_advice: z.boolean(),
  professional_advice_reason: z.string().optional().default(''),
});

export async function analyzeGrievanceWithAi(params: {
  grievance: {
    id: string;
    title: string;
    description: string;
    category: string;
    subcategory?: string | null;
    district?: string | null;
    constituency?: string | null;
    ward?: string | null;
    locality?: string | null;
    language: string;
  };
  documentSummaries: string[];
  existingRecentGrievances: Array<{
    id: string;
    title: string;
    category: string;
    district: string | null;
    ward: string | null;
    locality: string | null;
  }>;
  departmentNames: string[];
}) {
  const ai = getGeminiClient();

  // Optional grounded research step
  let researchNotes = 'Live web research unavailable for this analysis; rely on standard Andhra Pradesh governance procedures and clearly mark unverified specifics for human officer review.';
  const groundedSources: Array<{ title: string; url: string }> = [];

  try {
    const searchPrompt = `Find official Andhra Pradesh or Government of India grievance procedure, portal name, helpline, and required documents for:
Category: ${params.grievance.category}
Issue: ${params.grievance.title}
Details: ${params.grievance.description.slice(0, 600)}
Summarize verified procedures in 4-6 short bullets.`;
    const searchInteraction = await withRetry(() =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: searchPrompt,
        tools: [{ type: 'google_search' }],
        store: false,
      })
    );
    if (searchInteraction.output_text?.trim()) {
      researchNotes = searchInteraction.output_text.trim();
    }
    const seen = new Set<string>();
    for (const step of searchInteraction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                const safe = extractSafeUrl(ann.url);
                if (safe && !seen.has(safe)) {
                  seen.add(safe);
                  groundedSources.push({
                    url: safe,
                    title: (ann.title || new URL(safe).hostname).slice(0, 120),
                  });
                }
              }
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn('[governanceAi] Search grounding skipped:', err);
  }

  const nearbyList = params.existingRecentGrievances
    .filter((g) => g.id !== params.grievance.id)
    .slice(0, 30)
    .map(
      (g) =>
        `${g.id}: [${g.category}] ${g.title} (${[g.locality, g.ward, g.district].filter(Boolean).join(', ') || 'No location'})`
    )
    .join('\n');

  const prompt = `Analyze this citizen grievance for BOTH the Citizen Portal and the Government Administrative Portal.

Grievance ID: ${params.grievance.id}
Title: ${params.grievance.title}
Citizen-selected category: ${params.grievance.category}
Subcategory: ${params.grievance.subcategory || 'None'}
Location: ${[params.grievance.locality, params.grievance.ward, params.grievance.constituency, params.grievance.district].filter(Boolean).join(', ') || 'Not provided (do NOT invent any location!)'}
Preferred Language: ${params.grievance.language}
Description:
"""
${params.grievance.description}
"""

Uploaded Document Extractions:
${params.documentSummaries.length > 0 ? params.documentSummaries.join('\n---\n') : 'No attachments uploaded.'}

Available Government Departments:
${params.departmentNames.join(', ')}

Recent Grievances (for advisory duplicate/similarity detection — list matching IDs ONLY if truly similar issue & area):
${nearbyList || 'None yet.'}

Grounded Official Research Notes:
"""
${researchNotes}
"""

RULES:
- Never fabricate personal facts, legal sections, reference numbers, or location names. Use bracketed placeholders like [Your Full Name], [Date], [Ward Number].
- Choose recommended_category strictly from: ${GRIEVANCE_CATEGORIES.join(', ')}.
- Choose recommended_department_name strictly from the Available Government Departments list above.
- Clearly flag needs_professional_advice=true for legal disputes, medical emergencies, safety threats, or policy edge cases (AI guidance is NOT a substitute for a qualified lawyer or doctor!).
- official_response_draft and suggested_admin_actions are ADVISORY for authorized government officers.
- Provide BOTH english_draft (citizen formal application/letter in English) AND telugu_draft (in natural Telugu script).`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: CORE_SYSTEM_INSTRUCTION,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detected_language: { type: 'string', enum: ['telugu', 'tenglish', 'english'] },
            problem_summary: { type: 'string' },
            recommended_category: { type: 'string', enum: [...GRIEVANCE_CATEGORIES] },
            recommended_subcategory: { type: 'string' },
            recommended_department_name: { type: 'string' },
            recommended_priority: { type: 'string', enum: ['Critical', 'High', 'Normal'] },
            priority_reason: { type: 'string' },
            confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
            confidence_explanation: { type: 'string' },
            relevant_authority: { type: 'string' },
            applicable_procedures: { type: 'array', items: { type: 'string' } },
            legal_or_policy_notes: { type: 'string' },
            required_documents: { type: 'array', items: { type: 'string' } },
            missing_questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  importance: { type: 'string', enum: ['required', 'helpful'] },
                },
                required: ['question', 'importance'],
              },
            },
            solution_steps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  description: { type: 'string' },
                  authority: { type: 'string' },
                },
                required: ['title', 'description'],
              },
            },
            english_draft: { type: 'string' },
            telugu_draft: { type: 'string' },
            official_response_draft: { type: 'string' },
            suggested_admin_actions: { type: 'array', items: { type: 'string' } },
            duplicate_grievance_ids: { type: 'array', items: { type: 'string' } },
            needs_professional_advice: { type: 'boolean' },
            professional_advice_reason: { type: 'string' },
          },
          required: [
            'detected_language',
            'problem_summary',
            'recommended_category',
            'recommended_department_name',
            'recommended_priority',
            'priority_reason',
            'confidence',
            'confidence_explanation',
            'relevant_authority',
            'applicable_procedures',
            'legal_or_policy_notes',
            'required_documents',
            'missing_questions',
            'solution_steps',
            'english_draft',
            'telugu_draft',
            'official_response_draft',
            'suggested_admin_actions',
            'needs_professional_advice',
          ],
        },
      },
    })
  );

  const raw = stripCodeFences(interaction.output_text ?? '');
  if (!raw) throw new Error('Empty AI grievance analysis response.');
  const parsed = DualAnalysisSchema.parse(JSON.parse(raw));
  return {
    detectedLanguage: parsed.detected_language,
    problemSummary: parsed.problem_summary,
    recommendedCategory: sanitizeGrievanceCategory(parsed.recommended_category),
    recommendedSubcategory: parsed.recommended_subcategory?.trim() || null,
    recommendedDepartmentName: parsed.recommended_department_name,
    recommendedPriority: parsed.recommended_priority,
    priorityReason: parsed.priority_reason,
    confidence: parsed.confidence,
    confidenceExplanation: parsed.confidence_explanation,
    relevantAuthority: parsed.relevant_authority,
    applicableProcedures: parsed.applicable_procedures,
    legalOrPolicyNotes: parsed.legal_or_policy_notes,
    requiredDocuments: parsed.required_documents,
    missingQuestions: parsed.missing_questions.map((q) => ({ ...q, answered: false })),
    solutionSteps: parsed.solution_steps.map((s) => ({ ...s, completed: false })),
    englishDraft: parsed.english_draft,
    teluguDraft: parsed.telugu_draft,
    officialResponseDraft: parsed.official_response_draft,
    suggestedAdminActions: parsed.suggested_admin_actions,
    duplicateGrievanceIds: parsed.duplicate_grievance_ids ?? [],
    needsProfessionalAdvice: parsed.needs_professional_advice,
    professionalAdviceReason: parsed.professional_advice_reason?.trim() || null,
    groundedSources: groundedSources.slice(0, 6),
  };
}

/* ================= 3. Agentic Voice AI + Autonomous Form Filling ================= */
const CitizenAgentTurnSchema = z.object({
  detected_language: z.enum(['telugu', 'tenglish', 'english']),
  display_text: z.string().min(1),
  spoken_reply: z.string().min(1),
  suggested_task_stage: z.enum([
    'Understanding Request',
    'Collecting Information',
    'Preparing Documents',
    'Filling Form',
    'Awaiting Approval',
    'Executing Action',
    'Verifying Result',
    'Completed',
  ]),
  recommended_form_code: z.string().optional(),
  extracted_form_values: z
    .array(z.object({ key: z.string(), value: z.string() }))
    .max(25)
    .optional()
    .default([]),
  validation_warnings: z.array(z.string()).max(8).optional().default([]),
  proposed_approval: z
    .object({
      action_type: z.enum([
        'submit_grievance',
        'prepare_form_package',
        'manual_external_submission',
        'share_documents',
        'legal_declaration',
      ]),
      title: z.string().min(1),
      summary: z.string().min(1),
      destination: z.string().min(1),
      destination_url: z.string().optional(),
      information_to_share: z.string().min(1),
      can_auto_execute: z.boolean(),
      requires_extra_confirmation: z.boolean().optional().default(false),
      manual_steps: z.array(z.string()).max(6).optional().default([]),
    })
    .optional(),
});

export type DetectedSpeechLanguage = 'telugu' | 'tenglish' | 'english';

const ROMAN_TELUGU_CUES = new Set([
  'nenu',
  'naaku',
  'naa',
  'naku',
  'maa',
  'memu',
  'mee',
  'meeku',
  'ikkada',
  'akkada',
  'ekkada',
  'undi',
  'undhi',
  'ledu',
  'ledhu',
  'raavatledu',
  'ravatledu',
  'ravadam',
  'cheppandi',
  'cheyandi',
  'cheyyandi',
  'kavali',
  'kaavali',
  'samasya',
  'roju',
  'rojulu',
  'neellu',
  'neeru',
  'nunchi',
  'nundi',
  'gurinchi',
  'ayindi',
  'ayyindi',
  'vastundi',
  'vasthundi',
  'vellandi',
  'dabbulu',
  'sahayam',
  'prabhutva',
  'prabhutvam',
  'gramam',
  'palle',
  'namaskaram',
  'inka',
  'chala',
  'chaala',
  'kuda',
  'kooda',
  'lo',
  'ki',
  'tho',
  'ani',
  'kani',
  'kaani',
  'enduku',
  'ela',
  'eppudu',
  'enti',
  'emiti',
  'chestunnaru',
  'chestaru',
  'pettu',
  'pettandi',
  'chudandi',
]);

export function getLanguageDisplayLabel(lang: DetectedSpeechLanguage): string {
  if (lang === 'telugu') return 'తెలుగు (Telugu)';
  if (lang === 'tenglish') return 'Tenglish (Telugu + English)';
  return 'English';
}

export function detectSpeechLanguage(text: string): DetectedSpeechLanguage {
  const trimmed = text.trim();
  if (!trimmed) return 'english';

  const teluguChars = trimmed.match(/[\u0C00-\u0C7F]/g) ?? [];
  const latinWords = (trimmed.match(/[A-Za-z]{2,}/g) ?? []).map((w) => w.toLowerCase());

  if (teluguChars.length > 0) {
    // Pure Telugu vs mixed Telugu-script + English words (Tenglish)
    if (latinWords.length >= 2) {
      return 'tenglish';
    }
    return 'telugu';
  }

  // Romanized Tenglish detection when no Telugu script characters are present
  let teluguCueCount = 0;
  for (const w of latinWords) {
    if (ROMAN_TELUGU_CUES.has(w)) {
      teluguCueCount += 1;
    }
  }
  if (teluguCueCount >= 2 || (teluguCueCount === 1 && latinWords.length <= 6)) {
    return 'tenglish';
  }

  return 'english';
}

function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() || 'audio/webm';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a') return 'audio/m4a';
  return base;
}

export async function transcribeAndDetectSpeech(params: {
  audioBase64: string;
  mimeType: string;
  hintLanguage?: 'auto' | DetectedSpeechLanguage;
}): Promise<{
  transcript: string;
  detectedLanguage: DetectedSpeechLanguage;
  languageLabel: string;
  noSpeech?: boolean;
}> {
  const audioAi = getAudioGeminiClient();
  const normalizedMime = normalizeAudioMimeType(params.mimeType);
  const hintNote =
    params.hintLanguage === 'telugu'
      ? 'The speaker likely spoke Telugu or mixed Telugu-English.'
      : params.hintLanguage === 'english'
        ? 'The speaker likely spoke Indian English or mixed Telugu-English.'
        : params.hintLanguage === 'tenglish'
          ? 'The speaker likely mixed Telugu and English (Tenglish).'
          : 'Auto-detect whether the speaker spoke Telugu, English, or mixed Telugu-English (Tenglish).';

  const instruction = `Transcribe the spoken citizen audio verbatim for an Andhra Pradesh civic service platform.
${hintNote}
Strict transcription rules:
1. If the speaker speaks Telugu, transcribe ALL Telugu words strictly in Telugu script (తెలుగు లిపి) — NEVER use Devanagari/Hindi, Tamil, or Kannada script for Telugu speech.
2. If the speaker speaks English, transcribe accurately in clear English.
3. If the speaker naturally mixes Telugu and English in the same sentence (Tenglish, e.g. "మా area లో electricity problem ఉంది, yesterday నుంచి power లేదు"), preserve Telugu words strictly in Telugu script and English words in English — do NOT translate English words into Telugu or Telugu words into English.
4. Preserve names, ward numbers, villages, districts, durations, and original meaning accurately across accents and speaking speeds.
5. Output ONLY the exact transcribed spoken text with normal punctuation. Do not add labels, quotes, timestamps, or commentary. If the audio is completely silent or has no intelligible speech, return an empty string.`;

  const interaction = await withRetry(() =>
    audioAi.interactions.create({
      model: AUDIO_TRANSCRIBE_MODEL,
      input: [
        { type: 'text', text: instruction },
        { type: 'audio', data: params.audioBase64, mime_type: normalizedMime },
      ],
      store: false,
    })
  );

  const rawTranscript = (interaction.output_text ?? '')
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();

  if (!rawTranscript) {
    const fallbackLang: DetectedSpeechLanguage =
      params.hintLanguage && params.hintLanguage !== 'auto' ? params.hintLanguage : 'english';
    return {
      transcript: '',
      detectedLanguage: fallbackLang,
      languageLabel: getLanguageDisplayLabel(fallbackLang),
      noSpeech: true,
    };
  }

  let detectedLanguage = detectSpeechLanguage(rawTranscript);
  if (
    params.hintLanguage &&
    params.hintLanguage !== 'auto' &&
    params.hintLanguage === 'tenglish' &&
    detectedLanguage === 'telugu' &&
    /[A-Za-z]{2,}/.test(rawTranscript)
  ) {
    detectedLanguage = 'tenglish';
  }

  return {
    transcript: rawTranscript,
    detectedLanguage,
    languageLabel: getLanguageDisplayLabel(detectedLanguage),
    noSpeech: false,
  };
}

export async function synthesizeSpeechWav(params: {
  text: string;
  language: DetectedSpeechLanguage;
  voice?: string;
}): Promise<{
  audioBase64: string;
  mimeType: 'audio/wav';
}> {
  const cleanText = params.text
    .replace(/[*#`_{}[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1500);

  if (!cleanText) {
    throw new Error('No text provided for speech synthesis.');
  }

  const audioAi = getAudioGeminiClient();
  const hasTeluguScript = /[\u0C00-\u0C7F]/.test(cleanText);
  const bcp47Language =
    params.language === 'english' && !hasTeluguScript ? 'en-IN' : 'te-IN';

  const interaction = await withRetry(() =>
    audioAi.interactions.create({
      model: AUDIO_TTS_MODEL,
      input: cleanText,
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: bcp47Language,
            voice: params.voice?.trim() || 'Kore',
          },
        ],
      },
      store: false,
    })
  );

  const audioBase64 = interaction.output_audio?.data;
  if (!audioBase64) {
    throw new Error('Speech synthesis did not return audio data.');
  }

  return {
    audioBase64,
    mimeType: 'audio/wav',
  };
}

export async function runCitizenAgentTurn(params: {
  userMessage: string;
  language: 'auto' | 'telugu' | 'tenglish' | 'english';
  autoDetect?: boolean;
  history: Array<{ sender: string; text: string }>;
  templates: Array<{
    code: string;
    title: string;
    category: string;
    eligibilityNotes: string;
    apiConnected: boolean;
    officialPortalUrl: string | null;
    fieldsSchema: FormFieldDef[];
  }>;
  activeForm?: {
    code: string;
    title: string;
    filledData: Record<string, string>;
    fieldsSchema: FormFieldDef[];
    apiConnected: boolean;
    officialPortalUrl: string | null;
  } | null;
  documentExtractions: Array<{ type: string; summary: string; fields: Record<string, string> }>;
  currentStage: string;
}) {
  const ai = getGeminiClient();
  const heuristicDetected = detectSpeechLanguage(params.userMessage);
  const latinWords = params.userMessage.trim().match(/[A-Za-z]+/g) ?? [];
  const hasTeluguScript = /[\u0C00-\u0C7F]/.test(params.userMessage);
  const isVeryShortNonSentence = !hasTeluguScript && heuristicDetected === 'english' && latinWords.length <= 2;

  const useAutoDetect = params.autoDetect !== false || params.language === 'auto';
  const effectiveReplyLang: DetectedSpeechLanguage = useAutoDetect
    ? isVeryShortNonSentence && params.language !== 'auto' && params.history.length > 0
      ? params.language
      : heuristicDetected
    : params.language === 'auto'
      ? heuristicDetected
      : params.language;

  const langGuide =
    effectiveReplyLang === 'telugu'
      ? 'Respond in warm, natural Telugu script for BOTH display_text and spoken_reply (2-3 short clear sentences for spoken_reply). Set detected_language="telugu".'
      : effectiveReplyLang === 'tenglish'
        ? 'The citizen spoke/wrote mixed Telugu and English (Tenglish). Understand ALL Telugu and English words together without losing any meaning. Respond naturally in warm conversational Telugu script (or natural Tenglish in display_text and warm Telugu script in spoken_reply so Telugu voice TTS pronounces it clearly). Set detected_language="tenglish".'
        : 'Respond in warm, natural Indian English for display_text and spoken_reply (2-3 short clear sentences for spoken_reply). Set detected_language="english".';

  const templateSummary = params.templates
    .map(
      (t) =>
        `- ${t.code}: "${t.title}" (Category: ${t.category}, AutoSubmitConnected: ${t.apiConnected}, Fields: ${t.fieldsSchema.map((f) => `${f.key}${f.required ? '*' : ''}`).join(', ')})`
    )
    .join('\n');

  const activeFormBlock = params.activeForm
    ? `Active Form: ${params.activeForm.code} (${params.activeForm.title})\nAutoSubmitConnected: ${params.activeForm.apiConnected}\nFields:\n${params.activeForm.fieldsSchema
        .map(
          (f) =>
            `- ${f.key} ("${f.label}", required=${f.required}, type=${f.type}): current="${params.activeForm?.filledData[f.key] || ''}"`
        )
        .join('\n')}`
    : 'No active form selected yet. If the citizen wants to apply for a scheme, report a grievance, request water/sanitation help, legal aid draft, or scholarship inquiry, set recommended_form_code to the matching code!';

  const docBlock =
    params.documentExtractions.length > 0
      ? params.documentExtractions
          .map((d) => `${d.type}: ${d.summary} | Fields: ${JSON.stringify(d.fields)}`)
          .join('\n')
      : 'No uploaded documents extracted yet.';

  const historyBlock = params.history
    .slice(-12)
    .map((m) => `${m.sender.toUpperCase()}: ${m.text}`)
    .join('\n');

  const prompt = `You are PrajaSetu AI's personal Voice & Task Execution Agent assisting an Andhra Pradesh citizen.
Act like a warm, attentive human government-service guide — NEVER like a rigid command chatbot.
Do NOT repeatedly ask for details already given in the conversation, active form, or uploaded documents!

Current Task Stage: ${params.currentStage}

Available Official Form Templates:
${templateSummary}

${activeFormBlock}

Extracted Information from Citizen's Uploaded Documents (always ask citizen to confirm extracted facts!):
${docBlock}

Recent Conversation History:
${historyBlock || '(Start of conversation)'}

Citizen's Latest Message:
"""
${params.userMessage}
"""

Language Guidance:
${langGuide}
Detect whether the citizen spoke/typed Telugu, Tenglish, or English in detected_language.

Strict Rules:
1. Map any concrete facts shared by the citizen (or confirmed from documents) directly into extracted_form_values using the exact field "key" names of the active (or newly recommended) form! NEVER invent missing values like phone numbers, incomes, dates, or names.
2. Flag inconsistencies (e.g., invalid phone length, mismatch with uploaded documents, missing required field) in validation_warnings.
3. Advance suggested_task_stage logically:
   - Understanding Request -> Collecting Information -> Filling Form -> Awaiting Approval
4. When ALL required fields of the active form are filled (or the citizen explicitly says to prepare/submit/proceed), propose a concrete proposed_approval object describing what action you will perform BEFORE executing it:
   - If apiConnected=true (e.g., PrajaSetu public grievance / water-sanitation request), set action_type="submit_grievance" and can_auto_execute=true.
   - If apiConnected=false (external welfare/education/legal portal), set action_type="manual_external_submission" and can_auto_execute=false, with clear manual_steps (NEVER claim automated external submission, OTP bypass, or CAPTCHA bypass!).
   - Set requires_extra_confirmation=true for final submissions or legal declarations.
5. Never present AI legal or medical advice as a substitute for qualified professionals.
6. Omit proposed_approval if important required fields are still missing — instead ask naturally for just the next 1-2 missing fields.`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: CORE_SYSTEM_INSTRUCTION,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detected_language: { type: 'string', enum: ['telugu', 'tenglish', 'english'] },
            display_text: { type: 'string' },
            spoken_reply: { type: 'string' },
            suggested_task_stage: {
              type: 'string',
              enum: [
                'Understanding Request',
                'Collecting Information',
                'Preparing Documents',
                'Filling Form',
                'Awaiting Approval',
                'Executing Action',
                'Verifying Result',
                'Completed',
              ],
            },
            recommended_form_code: { type: 'string' },
            extracted_form_values: {
              type: 'array',
              items: {
                type: 'object',
                properties: { key: { type: 'string' }, value: { type: 'string' } },
                required: ['key', 'value'],
              },
            },
            validation_warnings: { type: 'array', items: { type: 'string' } },
            proposed_approval: {
              type: 'object',
              properties: {
                action_type: {
                  type: 'string',
                  enum: [
                    'submit_grievance',
                    'prepare_form_package',
                    'manual_external_submission',
                    'share_documents',
                    'legal_declaration',
                  ],
                },
                title: { type: 'string' },
                summary: { type: 'string' },
                destination: { type: 'string' },
                destination_url: { type: 'string' },
                information_to_share: { type: 'string' },
                can_auto_execute: { type: 'boolean' },
                requires_extra_confirmation: { type: 'boolean' },
                manual_steps: { type: 'array', items: { type: 'string' } },
              },
              required: [
                'action_type',
                'title',
                'summary',
                'destination',
                'information_to_share',
                'can_auto_execute',
              ],
            },
          },
          required: ['detected_language', 'display_text', 'spoken_reply', 'suggested_task_stage'],
        },
      },
    })
  );

  const raw = stripCodeFences(interaction.output_text ?? '');
  if (!raw) throw new Error('Empty AI agent response.');
  const parsed = CitizenAgentTurnSchema.parse(JSON.parse(raw));
  const fieldUpdates: Record<string, string> = {};
  for (const item of parsed.extracted_form_values ?? []) {
    if (item.key.trim() && item.value.trim()) {
      fieldUpdates[item.key.trim()] = item.value.trim();
    }
  }
  return {
    detectedLanguage: parsed.detected_language,
    displayText: parsed.display_text,
    spokenReply: parsed.spoken_reply,
    suggestedTaskStage: parsed.suggested_task_stage,
    recommendedFormCode: parsed.recommended_form_code?.trim() || undefined,
    extractedFormValues: fieldUpdates,
    validationWarnings: parsed.validation_warnings ?? [],
    proposedApproval: parsed.proposed_approval
      ? {
          ...parsed.proposed_approval,
          destinationUrl: extractSafeUrl(parsed.proposed_approval.destination_url),
        }
      : undefined,
  };
}

/* ================= 4. Government Officer AI Assistant ================= */
const OfficerReplySchema = z.object({
  summary: z.string().min(1),
  answer: z.string().min(1),
  suggested_actions: z.array(z.string()).max(6),
  official_response_draft: z.string().optional(),
  advisory_note: z.string().min(1),
});

export async function runOfficerAssistantTurn(params: {
  question: string;
  officerName: string;
  officerRole: string;
  departmentName?: string;
  grievanceContext?: string;
  portfolioSummary: string;
}) {
  const ai = getGeminiClient();
  const prompt = `You are the AI Administrative Assistant for the PrajaSetu Government Administrative Portal (Andhra Pradesh).
Assisting: ${params.officerName} (${params.officerRole}${params.departmentName ? `, ${params.departmentName}` : ''}).

Important Boundary:
ALL your recommendations, priority notes, reports, and response drafts are strictly ADVISORY. Only authorized government officers can approve administrative decisions, assign officers, reject complaints, or close grievances.

Portfolio Snapshot:
${params.portfolioSummary}

${params.grievanceContext ? `Selected Grievance Context:\n${params.grievanceContext}` : ''}

Officer Request:
"""
${params.question}
"""

Respond professionally, concisely, and practically with concrete administrative steps and, when appropriate, a formal draft citizen response.`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: CORE_SYSTEM_INSTRUCTION,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            answer: { type: 'string' },
            suggested_actions: { type: 'array', items: { type: 'string' } },
            official_response_draft: { type: 'string' },
            advisory_note: { type: 'string' },
          },
          required: ['summary', 'answer', 'suggested_actions', 'advisory_note'],
        },
      },
    })
  );

  const raw = stripCodeFences(interaction.output_text ?? '');
  if (!raw) throw new Error('Empty officer assistant response.');
  return OfficerReplySchema.parse(JSON.parse(raw));
}

/* ================= 5. AI Governance Intelligence ================= */
const GovIntelSchema = z.object({
  executive_overview: z.string().min(1),
  consolidated_clusters: z
    .array(
      z.object({
        cluster_title: z.string().min(1),
        category: z.string().min(1),
        area_label: z.string().min(1),
        severity: z.enum(['Critical', 'High', 'Moderate']),
        grievance_ids: z.array(z.string()).min(1),
        root_cause_hypothesis: z.string().min(1),
        recommended_department: z.string().min(1),
        recommended_inspection: z.string().min(1),
        preventive_actions: z.array(z.string()).max(4),
      })
    )
    .max(8),
  systemic_recommendations: z.array(z.string()).max(6),
});

export async function generateGovernanceIntelligence(
  rows: Array<{
    id: string;
    title: string;
    category: string;
    district: string | null;
    ward: string | null;
    locality: string | null;
    priority: string;
    status: string;
  }>
) {
  if (rows.length === 0) {
    return {
      executive_overview:
        'No grievances have been submitted yet. As citizens file issues, AI Governance Intelligence will automatically group related complaints and highlight recurring locality patterns.',
      consolidated_clusters: [],
      systemic_recommendations: [],
    };
  }
  const ai = getGeminiClient();
  const compact = rows
    .slice(0, 100)
    .map(
      (r) =>
        `${r.id} | ${r.category} | ${r.priority} | ${r.status} | Area: ${[r.locality, r.ward, r.district].filter(Boolean).join(', ') || 'Unspecified'} | ${r.title}`
    )
    .join('\n');

  const prompt = `Analyze these real citizen grievances to detect recurring public infrastructure, service, or welfare patterns across Andhra Pradesh.
IMPORTANT: Do NOT invent grievance IDs or locations. Reference ONLY IDs present in the list below. Never recommend automatically merging or closing individual grievances.

Grievances (${rows.length} total):
${compact}

Identify consolidated clusters (even small clusters of 2+ related complaints in the same category/area, or high-priority standalone patterns clearly labeled). Recommend inspections, preventive maintenance, and responsible departments.`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: CORE_SYSTEM_INSTRUCTION,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            executive_overview: { type: 'string' },
            consolidated_clusters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  cluster_title: { type: 'string' },
                  category: { type: 'string' },
                  area_label: { type: 'string' },
                  severity: { type: 'string', enum: ['Critical', 'High', 'Moderate'] },
                  grievance_ids: { type: 'array', items: { type: 'string' } },
                  root_cause_hypothesis: { type: 'string' },
                  recommended_department: { type: 'string' },
                  recommended_inspection: { type: 'string' },
                  preventive_actions: { type: 'array', items: { type: 'string' } },
                },
                required: [
                  'cluster_title',
                  'category',
                  'area_label',
                  'severity',
                  'grievance_ids',
                  'root_cause_hypothesis',
                  'recommended_department',
                  'recommended_inspection',
                  'preventive_actions',
                ],
              },
            },
            systemic_recommendations: { type: 'array', items: { type: 'string' } },
          },
          required: ['executive_overview', 'consolidated_clusters', 'systemic_recommendations'],
        },
      },
    })
  );

  const raw = stripCodeFences(interaction.output_text ?? '');
  if (!raw) throw new Error('Empty governance intelligence response.');
  return GovIntelSchema.parse(JSON.parse(raw));
}
