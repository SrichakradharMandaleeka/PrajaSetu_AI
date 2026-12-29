import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Loader2,
  Mic,
  Plus,
  RotateCcw,
  Send,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AP_DISTRICTS, CITIZEN_DEMO_SCENARIOS } from '../data/demoData';
import { UI_STRINGS } from '../data/i18n';
import {
  dataUrlToFile,
  deleteFileFromStorage,
  uploadFileToStorage,
} from '../lib/supabaseStorage';
import { CivicAnalysisResponse, LanguageMode } from '../types';
import {
  compressImageFile,
  formatCategoryLabel,
  formatDateTime,
  priorityTextClass,
  statusTextClass,
} from '../utils/format';
import { useSpeechOutput, useSpeechRecognition } from '../utils/speech';
import { LanguageSelector } from './LanguageSelector';

const LOADING_MESSAGES = [
  'Understanding your complaint...',
  'Checking for multiple civic issues...',
  'Identifying responsible departments...',
  'Assigning urgency and generating ticket IDs...',
];

export const CitizenVoicePortal: React.FC = () => {
  const {
    language,
    setLanguage,
    tickets,
    addTickets,
    civicResult,
    setCivicResult,
    openTicketInDashboard,
  } = useApp();
  const strings = UI_STRINGS[language].citizen;

  const [inputText, setInputText] = useState('');
  const [district, setDistrict] = useState('');
  const [constituency, setConstituency] = useState('');
  const [ward, setWard] = useState('');
  const [locality, setLocality] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined);
  const [imageSignedUrl, setImageSignedUrl] = useState<string | undefined>(undefined);
  const [imageStoragePath, setImageStoragePath] = useState<string | undefined>(undefined);
  const [imageRecordId, setImageRecordId] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string>('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const lastSubmittedRef = useRef<{ key: string; at: number } | null>(null);
  const photoDraftIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `draft-${Date.now()}`
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { speak, stop, isSpeaking, voiceNotice } = useSpeechOutput();

  const handleFinalTranscript = useCallback((chunk: string) => {
    setInputText((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
    setSubmitError(null);
    setDuplicateNotice(null);
  }, []);

  const {
    supported: micSupported,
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

  useEffect(() => {
    if (!isSubmitting) return;
    setLoadingStep(0);
    const interval = window.setInterval(() => {
      setLoadingStep((prev) => (prev + 1) % LOADING_MESSAGES.length);
    }, 1500);
    return () => window.clearInterval(interval);
  }, [isSubmitting]);

  const handleLanguageChange = (nextLang: LanguageMode) => {
    if (isListening) stopListening();
    stop();
    setLanguage(nextLang);
  };

  const handleToggleMic = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  const handleSelectDemo = (sampleLang: LanguageMode, text: string) => {
    if (isListening) stopListening();
    stop();
    setLanguage(sampleLang);
    setInputText(text);
    setSubmitError(null);
    setDuplicateNotice(null);
    clearMicError();
    if (civicResult) setCivicResult(null);
  };

  const handlePhotoChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    setImageError(null);
    const file = event.target.files?.[0];
    if (!file) return;
    const previousPath = imageStoragePath;
    const previousRecordId = imageRecordId;
    try {
      const compressed = await compressImageFile(file);
      setImageDataUrl(compressed);
      setImageName(file.name);
      setSubmitError(null);

      // Upload compressed photo to private Supabase Storage ("app-files")
      const uploadFile = dataUrlToFile(compressed, file.name);
      const uploaded = await uploadFileToStorage({
        featureName: 'civic-photos',
        itemId: photoDraftIdRef.current,
        file: uploadFile,
      });

      if (uploaded) {
        if (previousPath) {
          void deleteFileFromStorage({ path: previousPath, recordId: previousRecordId });
        }
        setImageStoragePath(uploaded.path);
        setImageSignedUrl(uploaded.signedUrl ?? undefined);
        setImageRecordId(uploaded.recordId);
      } else {
        setImageStoragePath(undefined);
        setImageSignedUrl(undefined);
        setImageRecordId(null);
      }
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not load the selected photo.');
    } finally {
      event.target.value = '';
    }
  };

  const handleRemovePhoto = () => {
    const pathToDelete = imageStoragePath;
    const recordIdToDelete = imageRecordId;
    setImageDataUrl(undefined);
    setImageSignedUrl(undefined);
    setImageStoragePath(undefined);
    setImageRecordId(null);
    setImageName('');
    setImageError(null);

    if (pathToDelete) {
      void deleteFileFromStorage({ path: pathToDelete, recordId: recordIdToDelete }).catch((err) => {
        console.warn('Could not delete removed photo from Storage:', err);
      });
    }
  };

  const handleClear = () => {
    if (isListening) stopListening();
    setInputText('');
    setSubmitError(null);
    setDuplicateNotice(null);
    clearMicError();
  };

  const handleSubmit = async (force = false) => {
    if (isSubmitting) return;
    if (isListening) stopListening();
    stop();

    const trimmed = inputText.trim();
    if (!trimmed && !imageDataUrl) {
      setSubmitError('Please speak or type your complaint, or attach a photo before submitting.');
      return;
    }

    const submissionKey = `${language}::${trimmed.toLowerCase()}::${imageDataUrl ? imageDataUrl.slice(0, 64) : ''}`;
    const now = Date.now();
    if (!force && lastSubmittedRef.current?.key === submissionKey && now - lastSubmittedRef.current.at < 30_000) {
      setDuplicateNotice('This exact complaint was just submitted. Edit the text or submit again only if it is a separate report.');
      return;
    }

    setSubmitError(null);
    setDuplicateNotice(null);
    setIsSubmitting(true);

    try {
      const hasLocation = Boolean(
        district.trim() || constituency.trim() || ward.trim() || locality.trim()
      );
      const response = await fetch('/api/civic/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          language,
          imageDataUrl,
          existingIds: tickets.map((t) => t.id),
          location: hasLocation
            ? {
                district: district.trim() || undefined,
                constituency: constituency.trim() || undefined,
                ward: ward.trim() || undefined,
                locality: locality.trim() || undefined,
              }
            : undefined,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.tickets)) {
        const message = data?.error || 'Could not process your complaint. Please try again.';
        throw new Error(message);
      }

      const result = data as CivicAnalysisResponse;
      const ticketsWithStoragePath = imageStoragePath
        ? result.tickets.map((t) => ({
            ...t,
            photoPath: imageStoragePath,
          }))
        : result.tickets;
      const enrichedResult: CivicAnalysisResponse = {
        ...result,
        tickets: ticketsWithStoragePath,
      };
      lastSubmittedRef.current = { key: submissionKey, at: Date.now() };
      addTickets(ticketsWithStoragePath);
      setCivicResult(enrichedResult);
    } catch (err) {
      const message =
        err instanceof TypeError
          ? 'Network error while reaching the server. Please check your connection and retry.'
          : err instanceof Error
            ? err.message
            : 'An unexpected error occurred while analyzing your complaint.';
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetForNew = () => {
    stop();
    setCivicResult(null);
    setInputText('');
    setDistrict('');
    setConstituency('');
    setWard('');
    setLocality('');
    setImageDataUrl(undefined);
    setImageSignedUrl(undefined);
    setImageStoragePath(undefined);
    setImageRecordId(null);
    setImageName('');
    setSubmitError(null);
    setDuplicateNotice(null);
    lastSubmittedRef.current = null;
    photoDraftIdRef.current =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `draft-${Date.now()}`;
  };

  const recentUserTickets = tickets.filter((t) => !t.isDemo).slice(0, 3);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      {/* Hero header */}
      <section className="text-center max-w-3xl mx-auto">
        <p className="text-xs sm:text-sm font-medium text-[#0D9488] mb-3">{strings.kicker}</p>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#102A43] text-balance leading-tight">
          {strings.heading}
        </h1>
        <p className="mt-4 text-base sm:text-lg text-[#64748B] leading-relaxed max-w-2xl mx-auto">
          {strings.subtitle}
        </p>

        <div className="mt-7 flex justify-center">
          <LanguageSelector value={language} onChange={handleLanguageChange} />
        </div>
      </section>

      {/* Main workspace: Confirmation OR Voice/Text Intake */}
      {civicResult ? (
        <section
          aria-live="polite"
          className="mt-10 bg-white border border-slate-200 rounded-xl p-6 sm:p-8"
        >
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-6 border-b border-slate-200">
            <div className="flex items-start gap-3.5">
              <CheckCircle2 className="w-7 h-7 text-[#0D9488] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#102A43]">
                  {civicResult.tickets.length === 1
                    ? '1 Civic Ticket Registered'
                    : `${civicResult.tickets.length} Independent Civic Tickets Registered`}
                </h2>
                <p className="mt-2 text-base text-[#172B4D] leading-relaxed">
                  {civicResult.display_text}
                </p>
                <p className="mt-2 text-xs text-[#64748B]">
                  Detected language: {civicResult.detected_language}
                  <span aria-hidden="true"> · </span>
                  {civicResult.tickets.length} issue{civicResult.tickets.length > 1 ? 's' : ''} routed
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                isSpeaking ? stop() : speak(civicResult.spoken_reply, language, 'civic-confirmation')
              }
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-[#102A43] text-white hover:bg-[#173B5E] transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#102A43]"
            >
              {isSpeaking ? (
                <>
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                  {strings.stopVoice}
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                  {strings.playVoice}
                </>
              )}
            </button>
          </div>

          {voiceNotice && (
            <p className="mt-4 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2">
              {voiceNotice}
            </p>
          )}

          {/* Independent tickets created */}
          <div className="mt-6 divide-y divide-slate-200">
            {civicResult.tickets.map((ticket, index) => (
              <div
                key={ticket.id}
                className="py-5 first:pt-1 last:pb-1 flex flex-col md:flex-row md:items-start md:justify-between gap-4"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B]">
                    <span className="font-mono font-semibold text-sm text-[#102A43] tabular-nums">
                      {ticket.id}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Ticket {index + 1}</span>
                    <span aria-hidden="true">·</span>
                    <span className={priorityTextClass(ticket.priority)}>
                      {ticket.priority} Priority
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={statusTextClass(ticket.status)}>{ticket.status}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatDateTime(ticket.createdAt)}</span>
                  </div>

                  <h3 className="font-display text-lg font-semibold text-[#102A43]">
                    {ticket.description}
                  </h3>

                  <p className="text-sm text-[#172B4D]">
                    <span className="font-medium">Department:</span> {ticket.department}
                    <span aria-hidden="true" className="mx-2 text-slate-300">|</span>
                    <span className="font-medium">Location:</span>{' '}
                    {[ticket.location, ticket.ward !== 'Not specified' ? ticket.ward : '', ticket.constituency, ticket.district]
                      .filter(Boolean)
                      .join(', ')}
                    <span aria-hidden="true" className="mx-2 text-slate-300">|</span>
                    <span className="font-medium">Category:</span>{' '}
                    {formatCategoryLabel(ticket.category)}
                  </p>

                  <p className="text-sm text-[#64748B]">
                    <span className="font-medium text-[#172B4D]">Priority rationale:</span>{' '}
                    {ticket.priorityReason}
                  </p>
                </div>

                <div className="shrink-0">
                  <button
                    type="button"
                    onClick={() => openTicketInDashboard(ticket.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[#102A43] border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    {strings.trackComplaint}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <p className="mt-6 pt-5 border-t border-slate-200 text-xs text-[#64748B]">
            {strings.demoNotice}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleResetForNew}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0D9488] rounded-lg hover:bg-[#0B7C72] transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {strings.submitAnother}
            </button>
            {civicResult.tickets[0] && (
              <button
                type="button"
                onClick={() => openTicketInDashboard(civicResult.tickets[0].id)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#102A43] border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Open in Representative Dashboard
              </button>
            )}
          </div>
        </section>
      ) : (
        <section className="mt-10 bg-white border border-slate-200 rounded-xl p-6 sm:p-10">
          {/* Voice-first microphone anchor */}
          <div className="flex flex-col items-center text-center">
            <div className="relative flex items-center justify-center">
              {isListening && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-[#0D9488]/30 animate-mic-ripple"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-[#0D9488]/20 animate-mic-ripple-delayed"
                  />
                </>
              )}
              <button
                type="button"
                onClick={handleToggleMic}
                disabled={isSubmitting}
                aria-pressed={isListening}
                aria-label={isListening ? 'Stop voice recording' : 'Start speaking your complaint'}
                className={`relative z-10 w-28 h-28 sm:w-32 sm:h-32 rounded-full flex flex-col items-center justify-center gap-1.5 transition-transform active:scale-95 focus:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 focus-visible:ring-[#102A43] disabled:opacity-60 ${
                  isListening
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'bg-[#102A43] text-white hover:bg-[#173B5E]'
                }`}
              >
                {isListening ? (
                  <Square className="w-8 h-8 fill-current" aria-hidden="true" />
                ) : (
                  <Mic className="w-9 h-9" aria-hidden="true" />
                )}
                <span className="text-sm font-semibold tracking-tight">
                  {isListening ? strings.micStopLabel : strings.micLabel}
                </span>
              </button>
            </div>

            <p
              className={`mt-4 text-sm font-medium ${
                isListening ? 'text-red-700' : 'text-[#64748B]'
              }`}
              aria-live="polite"
            >
              {isListening ? strings.listeningStatus : strings.micSupport}
            </p>

            {!micSupported && (
              <p className="mt-2 text-xs text-amber-800 max-w-md">
                Voice recognition is unavailable in this browser. Please type your complaint below.
              </p>
            )}

            {micError && (
              <div
                role="alert"
                className="mt-3 flex items-center gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2 max-w-lg text-left"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>{micError}</span>
              </div>
            )}
          </div>

          {/* Text & photo intake */}
          <div className="mt-8 max-w-3xl mx-auto">
            <div className="flex items-center justify-between gap-2 mb-2">
              <label
                htmlFor="civic-complaint-input"
                className="text-sm font-semibold text-[#102A43]"
              >
                {strings.inputLabel}
              </label>
              {(inputText || interimTranscript) && (
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={isSubmitting}
                  className="text-xs font-medium text-[#64748B] hover:text-[#102A43] transition-colors"
                >
                  {strings.clear}
                </button>
              )}
            </div>

            <textarea
              id="civic-complaint-input"
              rows={4}
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                setSubmitError(null);
                setDuplicateNotice(null);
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

            {/* Citizen-selected location fields */}
            <div className="mt-5 pt-4 border-t border-slate-100">
              <div className="flex items-baseline justify-between gap-2 mb-2.5">
                <span className="text-xs font-semibold text-[#102A43]">
                  Location details (optional)
                </span>
                <span className="text-xs text-[#64748B]">
                  Leave blank if already stated in your complaint
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="citizen-district" className="block text-[11px] font-medium text-[#64748B] mb-1">
                    District
                  </label>
                  <select
                    id="citizen-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    disabled={isSubmitting}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-[#172B4D] focus:border-[#102A43] focus:outline-none disabled:bg-slate-50"
                  >
                    <option value="">Select district</option>
                    {AP_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="citizen-constituency" className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Constituency
                  </label>
                  <input
                    id="citizen-constituency"
                    type="text"
                    value={constituency}
                    onChange={(e) => setConstituency(e.target.value)}
                    disabled={isSubmitting}
                    placeholder="Enter constituency"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#102A43] focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label htmlFor="citizen-ward" className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Ward
                  </label>
                  <input
                    id="citizen-ward"
                    type="text"
                    value={ward}
                    onChange={(e) => setWard(e.target.value)}
                    disabled={isSubmitting}
                    placeholder="e.g., Ward 12"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#102A43] focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label htmlFor="citizen-locality" className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Locality / Landmark
                  </label>
                  <input
                    id="citizen-locality"
                    type="text"
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    disabled={isSubmitting}
                    placeholder="Enter street or area"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#102A43] focus:outline-none disabled:bg-slate-50"
                  />
                </div>
              </div>
            </div>

            {/* Photo preview */}
            {imageDataUrl && (
              <div className="mt-4 flex items-center gap-4 p-3 rounded-lg bg-[#F5F7FA] border border-slate-200">
                <img
                  src={imageSignedUrl || imageDataUrl}
                  alt="Uploaded civic issue preview"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 object-cover rounded-md shrink-0 bg-slate-200"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[#102A43] truncate">
                    {imageName || 'Attached photo'}
                  </p>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Will be analyzed with Gemini multimodal vision when submitted.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  {strings.removePhoto}
                </button>
              </div>
            )}

            {imageError && (
              <p role="alert" className="mt-2 text-xs text-red-700">
                {imageError}
              </p>
            )}

            {duplicateNotice && (
              <div
                role="status"
                className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" aria-hidden="true" />
                  <span>{duplicateNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSubmit(true)}
                  className="px-3 py-1.5 text-xs font-semibold text-[#102A43] bg-white border border-amber-300 rounded-md hover:bg-amber-100 whitespace-nowrap shrink-0"
                >
                  Submit Anyway
                </button>
              </div>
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
                  onClick={() => handleSubmit(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-800 bg-white border border-red-300 rounded-md hover:bg-red-100 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}

            {/* Action bar */}
            <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoChange}
                  className="hidden"
                  id="civic-photo-upload"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#102A43] border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-60 whitespace-nowrap w-full sm:w-auto"
                >
                  <Camera className="w-4 h-4 text-[#0D9488]" aria-hidden="true" />
                  {imageDataUrl ? strings.changePhoto : strings.addPhoto}
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleSubmit(false)}
                disabled={isSubmitting}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm sm:text-base font-semibold text-white bg-[#102A43] rounded-lg hover:bg-[#173B5E] transition-colors disabled:opacity-70 whitespace-nowrap w-full sm:w-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#102A43]"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>{LOADING_MESSAGES[loadingStep]}</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" aria-hidden="true" />
                    {strings.submit}
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Quick Demo Scenarios */}
          <div className="mt-9 pt-7 border-t border-slate-200 max-w-3xl mx-auto">
            <h2 className="text-sm font-semibold text-[#102A43] mb-3">
              {strings.samplesHeading}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {CITIZEN_DEMO_SCENARIOS.map((demo) => (
                <button
                  key={demo.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSelectDemo(demo.language, demo.text)}
                  className="text-left p-3.5 rounded-lg border border-slate-200 bg-[#F5F7FA]/70 hover:bg-[#F5F7FA] hover:border-[#0D9488] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#102A43] disabled:opacity-60"
                >
                  <span className="block text-xs font-semibold text-[#0D9488]">
                    {demo.label}
                  </span>
                  <span className="mt-1.5 block text-sm text-[#172B4D] leading-snug line-clamp-3">
                    “{demo.text}”
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Recently submitted citizen tickets in this session */}
      {recentUserTickets.length > 0 && !civicResult && (
        <section className="mt-8 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="font-display text-base font-semibold text-[#102A43]">
              Your recent submissions
            </h2>
            <button
              type="button"
              onClick={() => openTicketInDashboard(recentUserTickets[0].id)}
              className="text-xs font-semibold text-[#0D9488] hover:underline whitespace-nowrap"
            >
              View all in dashboard
            </button>
          </div>
          <div className="divide-y divide-slate-200">
            {recentUserTickets.map((ticket) => (
              <div
                key={ticket.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#102A43] truncate">
                    {ticket.description}
                  </p>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    <span className="font-mono tabular-nums">{ticket.id}</span>
                    <span aria-hidden="true"> · </span>
                    {ticket.department}
                    <span aria-hidden="true"> · </span>
                    <span className={priorityTextClass(ticket.priority)}>{ticket.priority}</span>
                    <span aria-hidden="true"> · </span>
                    <span className={statusTextClass(ticket.status)}>{ticket.status}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openTicketInDashboard(ticket.id)}
                  className="text-xs font-medium text-[#102A43] hover:text-[#0D9488] whitespace-nowrap self-start sm:self-center"
                >
                  Track
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
