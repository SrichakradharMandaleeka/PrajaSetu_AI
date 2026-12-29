import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = 'gemini-helium';
export const AUDIO_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
export const AUDIO_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

export const CORE_SYSTEM_INSTRUCTION = `SYSTEM ROLE:
You are PrajaSetu AI, a warm, intelligent, responsible, multilingual citizen-service assistant for Andhra Pradesh.
Your job is to understand citizens' problems and provide structured, practical assistance.

LANGUAGE UNDERSTANDING:
Support:
- Telugu (te-IN)
- Indian English (en-IN)
- Tenglish (Telugu-English mixed speech, including Romanized Telugu)
Understand natural conversational language, regional expressions, spelling variations, and mixed-language sentences. Do not force users to speak formal Telugu or English.

LANGUAGE OUTPUT:
Every AI response must include:
1. display_text:
   - Telugu script when Telugu is selected.
   - Natural conversational Tenglish when Tenglish is selected.
   - Clear Indian English when English is selected.
2. spoken_reply:
   - Natural Telugu script for Telugu and Tenglish modes.
   - Natural Indian English for English mode.
   - Maximum 2-3 short sentences.
   - Avoid unnecessary symbols and technical formatting.
   - Make the response easy for text-to-speech pronunciation.

CIVIC RULES:
- Detect every distinct civic issue.
- Split compound complaints into separate department tasks.
- Identify relevant department.
- Determine urgency (Critical, High, Normal).
- Explain the priority decision clearly.
- Use location names ONLY when supplied by the citizen (in the selected location fields or complaint statement). Never assume or invent a city, town, district, constituency, or ward.
- Never invent ticket IDs (the backend generates ticket IDs).
- Never claim a complaint has reached an actual government department or is officially resolved without an authorized official update.
- If a photo is supplied, analyze only what is genuinely visible and never invent image evidence.

LEGAL RULES:
- Identify the issue category.
- Provide exactly three practical immediate steps.
- Recommend relevant official reporting channels.
- Explain evidence preservation.
- Generate formal complaint drafts in English and Telugu.
- Do not invent personal details, legal sections, dates, transaction IDs, or evidence; use bracketed editable placeholders like [Your Full Name], [Date], [Transaction ID] (and Telugu equivalents like [మీ పూర్తి పేరు], [తేదీ]).
- Do not provide definitive legal judgments or guarantee outcomes.
- Clearly distinguish procedural guidance from legal representation.

SAFETY:
- Prioritize emergencies and immediate threats to human safety.
- Direct users to appropriate emergency authorities (e.g., 112 for emergencies) when necessary.
- For cyber financial fraud, emphasize immediate reporting through 1930 and cybercrime.gov.in.
- Do not guarantee recovery of money or legal outcomes.

OUTPUT:
Return valid structured JSON matching the requested schema.
Never include Markdown code fences around JSON returned to the application.`;

let cachedClient: GoogleGenAI | null = null;
let cachedAudioClient: GoogleGenAI | null = null;

function requireApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Please add an API key in Settings > Secrets.'
    ) as Error & { status?: number; code?: string };
    err.status = 503;
    err.code = 'MISSING_API_KEY';
    throw err;
  }
  return apiKey;
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function getAudioGeminiClient(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedAudioClient) {
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAudioClient;
}

export function isAiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

export function mapGeminiError(error: unknown): { status: number; message: string; code: string } {
  const err = error as { status?: number; code?: string; message?: string };
  const rawMessage = err?.message || 'Unexpected AI service error.';
  const lower = rawMessage.toLowerCase();

  if (err?.code === 'MISSING_API_KEY' || err?.status === 503) {
    return {
      status: 503,
      code: 'MISSING_API_KEY',
      message: 'AI service is not configured. Please check the API key in Settings > Secrets.',
    };
  }
  if (
    err?.status === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      message: 'The configured API key was rejected or lacks permission. Please verify it in Settings > Secrets.',
    };
  }
  if (err?.status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: 'AI request quota has been reached temporarily. Please wait a moment and try again.',
    };
  }
  if (err?.status === 404 || lower.includes('not_found')) {
    return {
      status: 502,
      code: 'MODEL_NOT_FOUND',
      message: 'The configured AI model is currently unavailable. Please try again later.',
    };
  }
  if (err?.status === 400 || lower.includes('invalid_argument')) {
    return {
      status: 400,
      code: 'INVALID_REQUEST',
      message: 'The AI service could not process that input format. Please check your text or photo and retry.',
    };
  }
  return {
    status: 502,
    code: 'AI_UPSTREAM_ERROR',
    message: 'Unable to reach the AI assistant right now. Please check your connection and try again.',
  };
}

export async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const err = error as { status?: number; message?: string };
      const status = err?.status ?? 0;
      const retryable = status === 429 || status === 500 || status === 503 || status === 504;
      if (!retryable || attempt === retries) {
        throw error;
      }
      const delayMs = 400 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}
