import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mic,
  Pencil,
  RotateCcw,
  Save,
  Scale,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { FREE_LEGAL_AID_RESOURCES, LEGAL_DEMO_SCENARIOS } from '../data/demoData';
import { UI_STRINGS } from '../data/i18n';
import { LanguageMode, LegalAnalysisResponse } from '../types';
import { priorityTextClass } from '../utils/format';
import { downloadComplaintDraftPdf } from '../utils/pdfExport';
import { useSpeechOutput, useSpeechRecognition } from '../utils/speech';
import { LanguageSelector } from './LanguageSelector';

const LEGAL_LOADING_MESSAGES = [
  'Understanding your situation...',
  'Checking safety risks and relevant authority...',
  'Preparing your legal action checklist...',
  'Generating your English and Telugu complaint drafts...',
];

const SUPPORTED_TOPICS = [
  'Illegal Land Occupancy',
  'Cybercrime',
  'Fake Job Offers',
  'Digital Arrest Scams',
  'UPI & Banking Fraud',
  'Loan App Harassment',
  'Social Crimes',
  'Unpaid Daily Wages',
  'Small-Shop Contract Defaults',
  'Property & Civil Disputes',
];

export const LegalFirstAid: React.FC = () => {
  const { language, setLanguage, legalResult, setLegalResult } = useApp();
  const strings = UI_STRINGS[language].legal;

  const [inputText, setInputText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [englishDraft, setEnglishDraft] = useState('');
  const [teluguDraft, setTeluguDraft] = useState('');
  const [editingEnglish, setEditingEnglish] = useState(false);
  const [editingTelugu, setEditingTelugu] = useState(false);
  const [copiedLang, setCopiedLang] = useState<'en' | 'te' | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const { speak, stop, isSpeaking, voiceNotice } = useSpeechOutput();

  useEffect(() => {
    if (legalResult) {
      setEnglishDraft(legalResult.english_draft);
      setTeluguDraft(legalResult.telugu_draft);
      setEditingEnglish(false);
      setEditingTelugu(false);
    }
  }, [legalResult]);

  useEffect(() => {
    if (!isSubmitting) return;
    setLoadingStep(0);
    const interval = window.setInterval(() => {
      setLoadingStep((prev) => (prev + 1) % LEGAL_LOADING_MESSAGES.length);
    }, 1500);
    return () => window.clearInterval(interval);
  }, [isSubmitting]);

  const handleFinalTranscript = useCallback((chunk: string) => {
    setInputText((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
    setSubmitError(null);
  }, []);

  const {
    isListening,
    interimTranscript,
    error: micError,
    clearError: clearMicError,
    startListening,
    stopListening,
  } = useSpeechRecognition({
    language,
    onFinalTranscript: handleFinalTranscript,
  });

  const handleLanguageChange = (nextLang: LanguageMode) => {
    if (isListening) stopListening();
    stop();
    setLanguage(nextLang);
  };

  const handleSelectDemo = (sampleLang: LanguageMode, text: string) => {
    if (isListening) stopListening();
    stop();
    setLanguage(sampleLang);
    setInputText(text);
    setSubmitError(null);
    clearMicError();
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    if (isListening) stopListening();
    stop();

    const trimmed = inputText.trim();
    if (trimmed.length < 5) {
      setSubmitError('Please describe what happened in a few words before requesting guidance.');
      return;
    }

    setSubmitError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch('/api/legal/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed, language }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.action_checklist)) {
        throw new Error(data?.error || 'Could not generate legal guidance. Please try again.');
      }

      setLegalResult(data as LegalAnalysisResponse);
    } catch (err) {
      const message =
        err instanceof TypeError
          ? 'Network error while reaching the server. Please check your connection and retry.'
          : err instanceof Error
            ? err.message
            : 'An unexpected error occurred while preparing legal guidance.';
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopy = async (content: string, which: 'en' | 'te') => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(content);
      setCopiedLang(which);
      window.setTimeout(() => setCopiedLang(null), 2200);
    } catch {
      setCopyError('Clipboard access was blocked. You can click Edit Draft to select and copy manually.');
    }
  };

  const handleDownloadPdf = async () => {
    if (!legalResult || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      await downloadComplaintDraftPdf({
        title: legalResult.category,
        englishDraft,
        teluguDraft,
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      {/* Header */}
      <section className="no-print text-center max-w-3xl mx-auto">
        <p className="text-xs sm:text-sm font-medium text-[#0D9488] mb-3">{strings.kicker}</p>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#102A43] text-balance leading-tight">
          {strings.heading}
        </h1>
        <p className="mt-4 text-base sm:text-lg text-[#64748B] leading-relaxed">
          {strings.subtitle}
        </p>

        <div className="mt-7 flex justify-center">
          <LanguageSelector value={language} onChange={handleLanguageChange} />
        </div>
      </section>

      {/* Intake Card */}
      <section className="no-print mt-10 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-4xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center gap-6">
          <div className="relative flex items-center justify-center shrink-0 self-center sm:self-auto">
            {isListening && (
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-red-500/25 animate-mic-ripple"
              />
            )}
            <button
              type="button"
              onClick={() => (isListening ? stopListening() : startListening())}
              disabled={isSubmitting}
              aria-pressed={isListening}
              aria-label={isListening ? 'Stop voice input' : 'Start speaking about your legal issue'}
              className={`relative z-10 w-24 h-24 rounded-full flex flex-col items-center justify-center gap-1 transition-transform active:scale-95 focus:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 focus-visible:ring-[#102A43] disabled:opacity-60 ${
                isListening
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-[#102A43] text-white hover:bg-[#173B5E]'
              }`}
            >
              {isListening ? (
                <Square className="w-7 h-7 fill-current" aria-hidden="true" />
              ) : (
                <Mic className="w-7 h-7" aria-hidden="true" />
              )}
              <span className="text-xs font-semibold">
                {isListening ? strings.micStopLabel : strings.micLabel}
              </span>
            </button>
          </div>

          <div className="flex-1 w-full">
            <div className="flex items-center justify-between gap-2 mb-2">
              <label htmlFor="legal-input" className="text-sm font-semibold text-[#102A43]">
                {strings.inputLabel}
              </label>
              {inputText && (
                <button
                  type="button"
                  onClick={() => {
                    setInputText('');
                    setSubmitError(null);
                  }}
                  disabled={isSubmitting}
                  className="text-xs font-medium text-[#64748B] hover:text-[#102A43]"
                >
                  {strings.clear}
                </button>
              )}
            </div>
            <textarea
              id="legal-input"
              rows={3}
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                setSubmitError(null);
              }}
              disabled={isSubmitting}
              placeholder={strings.inputPlaceholder}
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base text-[#172B4D] placeholder:text-slate-400 focus:border-[#102A43] focus:outline-none focus:ring-2 focus:ring-[#102A43]/15 disabled:bg-slate-50 resize-y"
            />
            {interimTranscript && (
              <p className="mt-1.5 text-sm text-[#0D9488] italic" aria-live="polite">
                {interimTranscript}
              </p>
            )}
          </div>
        </div>

        {micError && (
          <p role="alert" className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2">
            {micError}
          </p>
        )}

        {submitError && (
          <div
            role="alert"
            className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-red-900 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
            <button
              type="button"
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-800 bg-white border border-red-300 rounded-md hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[#64748B]">
            Emergency? Call <span className="font-mono font-semibold text-[#102A43]">112</span> · Cyber financial fraud:{' '}
            <span className="font-mono font-semibold text-[#102A43]">1930</span>
          </p>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm sm:text-base font-semibold text-white bg-[#102A43] rounded-lg hover:bg-[#173B5E] transition-colors disabled:opacity-70 whitespace-nowrap"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>{LEGAL_LOADING_MESSAGES[loadingStep]}</span>
              </>
            ) : (
              <>
                <Scale className="w-4 h-4" aria-hidden="true" />
                {strings.submit}
              </>
            )}
          </button>
        </div>

        {/* Legal Demo Scenarios */}
        <div className="mt-7 pt-6 border-t border-slate-200">
          <h2 className="text-sm font-semibold text-[#102A43] mb-3">{strings.samplesHeading}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {LEGAL_DEMO_SCENARIOS.map((demo) => (
              <button
                key={demo.id}
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSelectDemo(demo.language, demo.text)}
                className="text-left p-3.5 rounded-lg border border-slate-200 bg-[#F5F7FA]/70 hover:bg-[#F5F7FA] hover:border-[#0D9488] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#102A43] disabled:opacity-60"
              >
                <span className="block text-xs font-semibold text-[#0D9488]">{demo.label}</span>
                <span className="mt-1.5 block text-sm text-[#172B4D] leading-snug line-clamp-3">
                  “{demo.text}”
                </span>
              </button>
            ))}
          </div>
          <p className="mt-4 text-xs text-[#64748B] leading-relaxed">
            Supported areas: {SUPPORTED_TOPICS.join(' · ')}
          </p>
        </div>
      </section>

      {/* AI Legal Triage + 3-Step Checklist + Dual-Language Drafts */}
      {legalResult && (
        <div className="mt-10 space-y-8" aria-live="polite">
          {/* Triage Summary & 3-Step Action Checklist */}
          <section className="no-print bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-slate-200">
              <div>
                <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-[#102A43]">{legalResult.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className={priorityTextClass(legalResult.urgency)}>
                    {legalResult.urgency} Urgency
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Authority: {legalResult.relevant_authority}</span>
                </p>
                <h2 className="mt-2 font-display text-2xl font-bold text-[#102A43]">
                  Procedural First-Aid Guidance
                </h2>
                <p className="mt-2 text-base text-[#172B4D] leading-relaxed max-w-3xl">
                  {legalResult.display_text}
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  isSpeaking ? stop() : speak(legalResult.spoken_reply, language, 'legal-reply')
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-[#102A43] text-white hover:bg-[#173B5E] transition-colors whitespace-nowrap shrink-0"
              >
                {isSpeaking ? (
                  <>
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                    Stop Voice
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                    Play Voice Explanation
                  </>
                )}
              </button>
            </div>

            {voiceNotice && (
              <p className="mt-4 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2">
                {voiceNotice}
              </p>
            )}

            {/* Safety concern row */}
            <div className="mt-5 flex items-start gap-3 p-4 rounded-lg bg-amber-50/70 border border-amber-200">
              <ShieldAlert className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm text-[#172B4D]">
                <span className="font-semibold text-[#102A43]">Safety & immediate attention: </span>
                {legalResult.immediate_safety_concerns}
              </div>
            </div>

            {/* 3-Step Action Checklist */}
            <div className="mt-7">
              <h3 className="font-display text-lg font-semibold text-[#102A43] mb-4">
                Your 3-Step Action Checklist
              </h3>
              <ol className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {legalResult.action_checklist.map((step, idx) => (
                  <li
                    key={idx}
                    className="p-4 rounded-lg bg-[#F5F7FA] border border-slate-200 flex flex-col gap-2"
                  >
                    <span className="font-mono text-xs font-semibold text-[#0D9488] tabular-nums">
                      Step {idx + 1} of 3
                    </span>
                    <p className="text-sm text-[#172B4D] leading-relaxed">{step}</p>
                  </li>
                ))}
              </ol>
            </div>

            {/* Evidence & Missing Info */}
            <div className="mt-7 pt-6 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-8">
              <div>
                <h3 className="text-sm font-semibold text-[#102A43] mb-2.5">
                  Evidence to preserve
                </h3>
                <ul className="space-y-2 text-sm text-[#172B4D] list-disc pl-5">
                  {legalResult.evidence_to_preserve.map((item, idx) => (
                    <li key={idx} className="leading-snug">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#102A43] mb-2.5">
                  Details to fill in before filing
                </h3>
                {legalResult.missing_information.length > 0 ? (
                  <ul className="space-y-2 text-sm text-[#64748B] list-disc pl-5">
                    {legalResult.missing_information.map((item, idx) => (
                      <li key={idx} className="leading-snug">
                        {item}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-[#64748B]">
                    Verify dates, your full name, contact information, and exact supporting references.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Dual-Language Complaint Draft Generator */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#102A43]">
                  Dual-Language Complaint Drafts
                </h2>
                <p className="mt-1 text-sm text-[#64748B]">
                  Review and replace bracketed placeholders like [Your Full Name] before submitting.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={isDownloadingPdf}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0D9488] rounded-lg hover:bg-[#0B7C72] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isDownloadingPdf ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Preparing PDF...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Download PDF
                  </>
                )}
              </button>
            </div>

            {copyError && (
              <p className="no-print mt-4 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2">
                {copyError}
              </p>
            )}

            <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
              {/* English Draft */}
              <div className="flex flex-col border border-slate-200 rounded-lg bg-[#F5F7FA]/40">
                <div className="no-print flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-white rounded-t-lg">
                  <h3 className="text-sm font-semibold text-[#102A43]">
                    English Complaint Draft
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingEnglish((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#102A43] border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      {editingEnglish ? (
                        <>
                          <Save className="w-3.5 h-3.5" aria-hidden="true" />
                          Done
                        </>
                      ) : (
                        <>
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Edit Draft
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(englishDraft, 'en')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#102A43] rounded-md hover:bg-[#173B5E] whitespace-nowrap"
                    >
                      {copiedLang === 'en' ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          Copy English Draft
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <div className="p-5 flex-1">
                  {editingEnglish ? (
                    <textarea
                      value={englishDraft}
                      onChange={(e) => setEnglishDraft(e.target.value)}
                      rows={18}
                      aria-label="Edit English complaint draft"
                      className="w-full h-full min-h-[340px] rounded-md border border-slate-300 bg-white p-3.5 text-sm leading-relaxed text-[#172B4D] focus:border-[#102A43] focus:outline-none"
                    />
                  ) : (
                    <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-[#172B4D]">
                      {englishDraft}
                    </pre>
                  )}
                </div>
              </div>

              {/* Telugu Draft */}
              <div className="flex flex-col border border-slate-200 rounded-lg bg-[#F5F7FA]/40">
                <div className="no-print flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-white rounded-t-lg">
                  <h3 className="text-sm font-semibold text-[#102A43]">
                    తెలుగు ఫిర్యాదు నమూనా (Telugu Draft)
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingTelugu((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#102A43] border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      {editingTelugu ? (
                        <>
                          <Save className="w-3.5 h-3.5" aria-hidden="true" />
                          Done
                        </>
                      ) : (
                        <>
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Edit Draft
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(teluguDraft, 'te')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#102A43] rounded-md hover:bg-[#173B5E] whitespace-nowrap"
                    >
                      {copiedLang === 'te' ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          Copy Telugu Draft
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <div className="p-5 flex-1">
                  {editingTelugu ? (
                    <textarea
                      value={teluguDraft}
                      onChange={(e) => setTeluguDraft(e.target.value)}
                      rows={18}
                      aria-label="Edit Telugu complaint draft"
                      className="w-full h-full min-h-[340px] rounded-md border border-slate-300 bg-white p-3.5 text-sm leading-loose text-[#172B4D] focus:border-[#102A43] focus:outline-none"
                    />
                  ) : (
                    <pre className="whitespace-pre-wrap font-sans text-sm leading-loose text-[#172B4D]">
                      {teluguDraft}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Free Legal Help Directory */}
      <section className="no-print mt-10 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-5 border-b border-slate-200">
          <div>
            <h2 className="font-display text-xl font-bold text-[#102A43]">Free Legal Help</h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Official statutory institutions offering legal assistance. Free legal aid depends on applicable eligibility criteria under the Legal Services Authorities Act.
            </p>
          </div>
          <a
            href="https://cybercrime.gov.in/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D9488] hover:underline whitespace-nowrap shrink-0"
          >
            cybercrime.gov.in
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-6">
          {FREE_LEGAL_AID_RESOURCES.map((item) => (
            <div key={item.name} className="space-y-1.5">
              <h3 className="text-sm font-semibold text-[#102A43]">{item.name}</h3>
              <p className="text-sm text-[#64748B] leading-relaxed">{item.role}</p>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488] hover:underline pt-0.5"
              >
                {item.urlLabel}
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* Legal Disclaimer */}
      <footer className="no-print mt-8 text-center max-w-3xl mx-auto">
        <p className="text-xs text-[#64748B] leading-relaxed">{strings.disclaimer}</p>
      </footer>
    </div>
  );
};
