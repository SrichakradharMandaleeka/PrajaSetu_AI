import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Upload,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePlatform } from '../context/PlatformContext';
import { deleteFileFromStorage, uploadFileToStorage } from '../lib/supabaseStorage';
import type {
  ActionApprovalDTO,
  AgentTaskDTO,
  Department,
  EntityId,
  FormTemplateDTO,
  GrievanceDTO,
  LanguageMode,
  Ticket,
} from '../types';
import { apiFetch } from '../utils/api';
import { fileToDataUrl, downloadSingleDocumentPdf } from '../utils/casePdf';
import { useSpeechOutput, useSpeechRecognition } from '../utils/speech';

const NINE_TASK_STAGES = [
  { key: 'Understand Request', label: 'Understand Request' },
  { key: 'Collect Details', label: 'Collect Details' },
  { key: 'Prepare Documents', label: 'Prepare Documents' },
  { key: 'Fill Form', label: 'Fill Form' },
  { key: 'Review', label: 'Review' },
  { key: 'Await Permission', label: 'Await Permission' },
  { key: 'Execute', label: 'Execute' },
  { key: 'Verify', label: 'Verify' },
  { key: 'Completed', label: 'Completed' },
] as const;

function mapServerStageToNineIndex(stage?: string | null): number {
  switch (stage) {
    case 'Understanding Request':
    case 'Understand Request':
      return 0;
    case 'Collecting Information':
    case 'Collect Details':
      return 1;
    case 'Preparing Documents':
    case 'Prepare Documents':
      return 2;
    case 'Filling Form':
    case 'Fill Form':
      return 3;
    case 'Review':
      return 4;
    case 'Awaiting Approval':
    case 'Await Permission':
      return 5;
    case 'Executing Action':
    case 'Execute':
      return 6;
    case 'Verifying Result':
    case 'Verify':
      return 7;
    case 'Completed':
      return 8;
    default:
      return 0;
  }
}

const TEMPLATE_CAT_TO_DEPT: Record<string, Department> = {
  'Public Infrastructure': 'Roads and Buildings',
  'Water and Sanitation': 'Water Supply',
  Electricity: 'Energy',
  'Legal Assistance': 'Home / Police',
  'Government Schemes': 'Municipal Administration',
  Healthcare: 'Other Local Authorities',
  Education: 'Other Local Authorities',
  Agriculture: 'Other Local Authorities',
  'Public Safety': 'Home / Police',
};

function buildGreetingMessage(language: LanguageMode, templateTitle?: string): { text: string; spoken: string } {
  if (language === 'telugu') {
    const text = templateTitle
      ? `నమస్కారం! నేను "${templateTitle}" ఫారమ్ పూర్తి చేయడానికి సహాయం చేస్తాను. మీ సమస్య లేదా వివరాలను మాట్లాడండి లేదా టైప్ చేయండి.`
      : 'నమస్కారం! నేను ప్రజాసేతు AI వాయిస్ సహాయకుడిని. మీ సమస్యను చెప్పండి — నేను సరైన విభాగం, ఫారమ్ మరియు దరఖాస్తును సిద్ధం చేస్తాను. మీ అనుమతి లేకుండా ఏ పనీ చేయను.';
    return { text, spoken: text };
  }
  if (language === 'tenglish') {
    const text = templateTitle
      ? `Namaskaram! Nenu "${templateTitle}" form fill cheyyadaniki help chestanu. Mee details voice tho cheppandi leda type cheyyandi.`
      : 'Namaskaram! Nenu PrajaSetu AI Voice Assistant. Mee problem cheppandi — nenu form prepare chesi, documents check chesi, mee permission tarvate submit chestanu.';
    return { text, spoken: text };
  }
  const text = templateTitle
    ? `Hello! I can help you prepare "${templateTitle}". Tell me your details by speaking or typing, and I will fill the form and ask for your permission before submitting.`
    : 'Hello! I am your PrajaSetu AI Voice Assistant. Describe your issue or the government service you need. I will ask follow-up questions, fill the form, and always request your permission before taking action.';
  return { text, spoken: text };
}

interface PublicTurnResponse {
  turn: {
    detectedLanguage: LanguageMode;
    displayText: string;
    spokenReply: string;
    suggestedTaskStage: string;
    recommendedFormCode?: string;
    extractedFormValues: Record<string, string>;
    validationWarnings: string[];
    proposedApproval?: {
      action_type: string;
      title: string;
      summary: string;
      destination: string;
      destinationUrl?: string | null;
      information_to_share: string;
      can_auto_execute: boolean;
      requires_extra_confirmation?: boolean;
      manual_steps?: string[];
    };
  };
}

interface ConvMessage {
  id: EntityId;
  sender: string;
  senderName: string;
  language: string;
  text: string;
  spokenReply?: string | null;
  inputMode: string;
  createdAt: string;
}

interface ExtractedDocResult {
  document: { id: EntityId; originalName: string };
  storagePath?: string;
  signedUrl?: string | null;
  recordId?: string | null;
  extraction: {
    id: EntityId;
    detectedDocumentType: string;
    summary: string;
    extractedFields: Record<string, string>;
    extractedFacts: string[];
    missingFields: string[];
    inconsistencies: string[];
    confirmedByCitizen: boolean;
  } | null;
}

export const AgenticVoiceWorkspace: React.FC<{ onOpenGrievance?: (id: string) => void }> = ({
  onOpenGrievance,
}) => {
  const {
    templates,
    tasks,
    refreshTasks,
    refreshGrievances,
    profile,
    supabaseUser,
    isGuestMode,
    addGuestGrievanceDemo,
  } = usePlatform();
  const { addTickets } = useApp();
  const isGuestOnly = Boolean(isGuestMode && !profile && !supabaseUser);
  const useStatelessMode = isGuestOnly || !profile;

  const [publicTemplates, setPublicTemplates] = useState<FormTemplateDTO[]>([]);
  const availableTemplates = templates.length > 0 ? templates : publicTemplates;

  const [localTasks, setLocalTasks] = useState<AgentTaskDTO[]>([]);
  const [localMessagesByTask, setLocalMessagesByTask] = useState<Record<string, ConvMessage[]>>({});
  const displayedTasks = useStatelessMode ? localTasks : tasks;

  const [selectedTaskId, setSelectedTaskId] = useState<EntityId | null>(displayedTasks[0]?.id ?? null);
  const [activeTask, setActiveTask] = useState<AgentTaskDTO | null>(displayedTasks[0] ?? null);
  const [messages, setMessages] = useState<ConvMessage[]>([]);
  const [language, setLanguage] = useState<LanguageMode>(profile?.preferredLanguage ?? 'english');
  const [autoDetectLanguage, setAutoDetectLanguage] = useState(true);
  const [detectedLangBanner, setDetectedLangBanner] = useState<{
    lang: LanguageMode;
    label: string;
  } | null>(null);
  const [textInput, setTextInput] = useState('');
  const [sending, setSending] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [lastSpoken, setLastSpoken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formEdits, setFormEdits] = useState<Record<string, string>>({});
  const [savingForm, setSavingForm] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadedDocs, setUploadedDocs] = useState<ExtractedDocResult[]>([]);
  const [extraConfirmMap, setExtraConfirmMap] = useState<Record<string, boolean>>({});
  const [editingApproval, setEditingApproval] = useState<ActionApprovalDTO | null>(null);
  const [editApprovalText, setEditApprovalText] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pendingVoiceTranscript, setPendingVoiceTranscript] = useState<{
    text: string;
    detectedLanguage: LanguageMode;
    languageLabel: string;
    durationMs: number;
  } | null>(null);

  const {
    isSpeaking: speaking,
    isPaused,
    isLoadingAudio,
    voiceNotice,
    error: ttsError,
    clearError: clearTtsError,
    speak,
    repeat: repeatSpeaking,
    stop: stopSpeaking,
    pause: pauseSpeaking,
    resume: resumeSpeaking,
  } = useSpeechOutput();
  const {
    isListening: listening,
    isTranscribing,
    interimTranscript,
    audioLevel,
    durationMs: recordingDurationMs,
    error: speechError,
    clearError: clearSpeechError,
    supported: speechSupported,
    startListening: startMic,
    stopListening: stopMic,
    retry: retryMic,
  } = useSpeechRecognition({
    language,
    autoDetect: autoDetectLanguage,
    onDetectedLanguage: (detectedLang, label) => {
      setDetectedLangBanner({ lang: detectedLang, label });
      if (autoDetectLanguage) {
        setLanguage(detectedLang);
      }
    },
    onFinalTranscript: (chunk, meta) => {
      const detectedLang = meta?.detectedLanguage || language;
      const label =
        meta?.languageLabel ||
        (detectedLang === 'telugu'
          ? 'తెలుగు (Telugu)'
          : detectedLang === 'tenglish'
            ? 'Tenglish (Telugu + English)'
            : 'English');
      setDetectedLangBanner({ lang: detectedLang, label });
      if (autoDetectLanguage) {
        setLanguage(detectedLang);
      }
      setPendingVoiceTranscript({
        text: chunk.trim(),
        detectedLanguage: detectedLang,
        languageLabel: label,
        durationMs: meta?.durationMs ?? 0,
      });
    },
  });

  // Load public read-only form catalog so Supabase & Guest users also get all 5 official form launchers
  useEffect(() => {
    if (templates.length > 0) return;
    let cancelled = false;
    fetch('/api/forms/public-templates')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Failed'))))
      .then((data: { templates?: FormTemplateDTO[] }) => {
        if (!cancelled && Array.isArray(data.templates)) {
          setPublicTemplates(data.templates);
        }
      })
      .catch(() => {
        // Non-fatal: users can still chat directly
      });
    return () => {
      cancelled = true;
    };
  }, [templates.length]);

  useEffect(() => {
    if (!selectedTaskId && displayedTasks.length > 0) {
      setSelectedTaskId(displayedTasks[0].id);
    }
  }, [displayedTasks, selectedTaskId]);

  const lastTaskIdRef = useRef<EntityId | null>(null);
  useEffect(() => {
    const found = displayedTasks.find((t) => String(t.id) === String(selectedTaskId)) ?? null;
    setActiveTask(found);
    if (String(lastTaskIdRef.current ?? '') !== String(selectedTaskId ?? '')) {
      lastTaskIdRef.current = selectedTaskId;
      setFormEdits(found?.formSubmission?.filledData ?? {});
    }
  }, [displayedTasks, selectedTaskId]);

  useEffect(() => {
    if (useStatelessMode) {
      setMessages(selectedTaskId ? localMessagesByTask[String(selectedTaskId)] ?? [] : []);
      return;
    }
    if (!activeTask?.conversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    apiFetch<{ messages: ConvMessage[] }>(`/api/agent/conversations/${activeTask.conversationId}`)
      .then((res) => {
        if (!cancelled) {
          setMessages(res.messages);
          const lastAi = [...res.messages].reverse().find((m) => m.sender === 'ai');
          if (lastAi?.spokenReply) setLastSpoken(lastAi.spokenReply);
        }
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTask?.conversationId, localMessagesByTask, selectedTaskId, useStatelessMode]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const computeMissingRequired = useCallback(
    (tpl: FormTemplateDTO | undefined, filled: Record<string, string>) => {
      if (!tpl) return [];
      return tpl.fieldsSchema
        .filter((f) => f.required && !String(filled[f.key] ?? '').trim())
        .map((f) => f.label);
    },
    []
  );

  const createLocalTask = useCallback(
    (templateCode?: string): AgentTaskDTO => {
      const tpl = availableTemplates.find((t) => t.code === templateCode);
      const taskId = Date.now() + Math.floor(Math.random() * 1000);
      const nowIso = new Date().toISOString();
      const missing = computeMissingRequired(tpl, {});
      const task: AgentTaskDTO = {
        id: taskId,
        conversationId: taskId,
        grievanceId: null,
        taskType: tpl ? 'form_assistance' : 'grievance_submission',
        title: tpl ? tpl.title : 'AI Voice Assistance Session',
        currentStage: tpl ? 'Collecting Information' : 'Understanding Request',
        status: 'active',
        planSummary: tpl ? tpl.description : 'Listening to citizen request and preparing guidance.',
        collectedData: {},
        createdAt: nowIso,
        updatedAt: nowIso,
        steps: [],
        formSubmission: tpl
          ? {
              id: taskId,
              templateId: tpl.id,
              templateCode: tpl.code,
              templateTitle: tpl.title,
              apiConnected: tpl.apiConnected,
              officialPortalUrl: tpl.officialPortalUrl,
              fieldsSchema: tpl.fieldsSchema,
              filledData: {},
              validationWarnings: [],
              missingFields: missing,
              status: 'draft',
              referenceNumber: null,
            }
          : null,
        approvals: [],
      };
      const greeting = buildGreetingMessage(language, tpl?.title);
      const greetingMsg: ConvMessage = {
        id: taskId + 1,
        sender: 'ai',
        senderName: 'PrajaSetu AI',
        language,
        text: greeting.text,
        spokenReply: greeting.spoken,
        inputMode: 'text',
        createdAt: nowIso,
      };
      setLocalTasks((prev) => [task, ...prev]);
      setLocalMessagesByTask((prev) => ({ ...prev, [String(taskId)]: [greetingMsg] }));
      setSelectedTaskId(taskId);
      setActiveTask(task);
      setMessages([greetingMsg]);
      setLastSpoken(greeting.spoken);
      if (voiceEnabled) {
        speak(greeting.spoken, language);
      }
      return task;
    },
    [availableTemplates, computeMissingRequired, language, speak, voiceEnabled]
  );

  const startNewTask = useCallback(
    async (templateCode?: string) => {
      setError(null);
      setNotice(null);
      if (useStatelessMode) {
        createLocalTask(templateCode);
        setNotice('New AI voice session started. Tap the mic or type to continue.');
        return;
      }
      try {
        const tpl = availableTemplates.find((t) => t.code === templateCode);
        const res = await apiFetch<{ task: AgentTaskDTO; conversationId: EntityId }>(
          '/api/agent/tasks',
          {
            method: 'POST',
            body: JSON.stringify({
              title: tpl ? tpl.title : 'AI Voice Assistance Session',
              templateCode,
              language,
              taskType: tpl ? 'form_assistance' : 'grievance_submission',
            }),
          }
        );
        await refreshTasks();
        setSelectedTaskId(res.task.id);
        setActiveTask(res.task);
        setNotice('New AI task session started. Speak or type to begin.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not start session.');
      }
    },
    [availableTemplates, createLocalTask, language, refreshTasks, useStatelessMode]
  );

  const updateLocalTask = useCallback(
    (taskId: EntityId, updater: (prev: AgentTaskDTO) => AgentTaskDTO) => {
      setLocalTasks((prev) => prev.map((t) => (String(t.id) === String(taskId) ? updater(t) : t)));
      setActiveTask((prev) => (prev && String(prev.id) === String(taskId) ? updater(prev) : prev));
    },
    []
  );

  const sendMessage = useCallback(
    async (rawText: string, mode: 'text' | 'voice' = 'text') => {
      const cleaned = rawText.trim();
      if (!cleaned || sending) return;
      setError(null);
      setNotice(null);
      setSending(true);
      stopSpeaking();

      const senderLabel =
        profile?.fullName ||
        supabaseUser?.email?.split('@')[0] ||
        (isGuestMode ? 'Guest Citizen' : 'You');

      if (useStatelessMode) {
        try {
          const currentTask = activeTask ?? createLocalTask();
          const tempUserMsg: ConvMessage = {
            id: Date.now(),
            sender: 'user',
            senderName: senderLabel,
            language,
            text: cleaned,
            inputMode: mode,
            createdAt: new Date().toISOString(),
          };
          const existingHistory = localMessagesByTask[String(currentTask.id)] ?? [];
          const nextHistory = [...existingHistory, tempUserMsg];
          setLocalMessagesByTask((prev) => ({ ...prev, [String(currentTask.id)]: nextHistory }));
          setMessages(nextHistory);
          setTextInput('');
          setPendingVoiceTranscript(null);

          const resp = await fetch('/api/agent/public-turn', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userMessage: cleaned,
              language,
              autoDetect: autoDetectLanguage,
              history: nextHistory
                .slice(-20)
                .map((m) => ({ sender: m.sender === 'user' ? 'user' : 'ai', text: m.text })),
              activeFormCode: currentTask.formSubmission?.templateCode ?? null,
              filledData: {
                ...(currentTask.formSubmission?.filledData ?? {}),
                ...formEdits,
              },
              documentExtractions: uploadedDocs
                .filter((d) => Boolean(d.extraction))
                .map((d) => ({
                  type: d.extraction!.detectedDocumentType,
                  summary: d.extraction!.summary,
                  fields: d.extraction!.extractedFields,
                })),
              currentStage: currentTask.currentStage,
            }),
          });

          const data = (await resp.json().catch(() => ({}))) as Partial<PublicTurnResponse> & {
            error?: string;
          };
          if (!resp.ok || !data.turn) {
            throw new Error(data.error || 'Could not reach the AI assistant right now.');
          }

          const { turn } = data;
          const resolvedLang = turn.detectedLanguage || language;
          if (autoDetectLanguage && turn.detectedLanguage) {
            setLanguage(turn.detectedLanguage);
            setDetectedLangBanner({
              lang: turn.detectedLanguage,
              label:
                turn.detectedLanguage === 'telugu'
                  ? 'తెలుగు (Telugu)'
                  : turn.detectedLanguage === 'tenglish'
                    ? 'Tenglish (Telugu + English)'
                    : 'English',
            });
          }
          const aiMsg: ConvMessage = {
            id: Date.now() + 1,
            sender: 'ai',
            senderName: 'PrajaSetu AI',
            language: resolvedLang,
            text: turn.displayText,
            spokenReply: turn.spokenReply,
            inputMode: 'text',
            createdAt: new Date().toISOString(),
          };
          const updatedMsgs = [...nextHistory, aiMsg];
          setLocalMessagesByTask((prev) => ({ ...prev, [String(currentTask.id)]: updatedMsgs }));
          setMessages(updatedMsgs);

          const matchedTpl =
            (turn.recommendedFormCode
              ? availableTemplates.find((t) => t.code === turn.recommendedFormCode)
              : undefined) ||
            (currentTask.formSubmission
              ? availableTemplates.find((t) => t.code === currentTask.formSubmission!.templateCode)
              : undefined);

          const mergedData: Record<string, string> = {
            ...(currentTask.formSubmission?.filledData ?? {}),
            ...formEdits,
            ...(turn.extractedFormValues ?? {}),
          };
          setFormEdits(mergedData);

          const newApproval: ActionApprovalDTO | null = turn.proposedApproval
            ? {
                id: Date.now() + 2,
                taskId: currentTask.id,
                grievanceId: null,
                formSubmissionId: matchedTpl ? currentTask.id : null,
                actionType: turn.proposedApproval.action_type,
                title: turn.proposedApproval.title,
                summary: turn.proposedApproval.summary,
                destination: turn.proposedApproval.destination,
                destinationUrl: turn.proposedApproval.destinationUrl ?? null,
                informationToShare: turn.proposedApproval.information_to_share,
                canAutoExecute: turn.proposedApproval.can_auto_execute,
                requiresExtraConfirmation: Boolean(turn.proposedApproval.requires_extra_confirmation),
                manualSteps: turn.proposedApproval.manual_steps ?? [],
                status: 'pending_approval',
                version: 1,
                citizenNote: null,
                decidedAt: null,
                createdAt: new Date().toISOString(),
                logs: [],
              }
            : null;

          updateLocalTask(currentTask.id, (prev) => ({
            ...prev,
            title: matchedTpl ? matchedTpl.title : prev.title,
            currentStage: newApproval ? 'Awaiting Approval' : turn.suggestedTaskStage || prev.currentStage,
            collectedData: mergedData,
            updatedAt: new Date().toISOString(),
            formSubmission: matchedTpl
              ? {
                  id: prev.formSubmission?.id ?? currentTask.id,
                  templateId: matchedTpl.id,
                  templateCode: matchedTpl.code,
                  templateTitle: matchedTpl.title,
                  apiConnected: matchedTpl.apiConnected,
                  officialPortalUrl: matchedTpl.officialPortalUrl,
                  fieldsSchema: matchedTpl.fieldsSchema,
                  filledData: mergedData,
                  validationWarnings: turn.validationWarnings ?? [],
                  missingFields: computeMissingRequired(matchedTpl, mergedData),
                  status: prev.formSubmission?.status ?? 'draft',
                  referenceNumber: prev.formSubmission?.referenceNumber ?? null,
                }
              : prev.formSubmission,
            approvals: newApproval
              ? [newApproval, ...prev.approvals.filter((a) => a.status !== 'pending_approval')]
              : prev.approvals,
          }));

          const replySpeech = turn.spokenReply || turn.displayText;
          setLastSpoken(replySpeech);
          if (voiceEnabled && replySpeech) {
            speak(replySpeech, turn.detectedLanguage || language);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Message could not be processed.');
        } finally {
          setSending(false);
        }
        return;
      }

      let convId = activeTask?.conversationId;
      try {
        if (!convId) {
          const started = await apiFetch<{ task: AgentTaskDTO; conversationId: EntityId }>(
            '/api/agent/tasks',
            {
              method: 'POST',
              body: JSON.stringify({
                title: 'AI Voice Service Request',
                language,
                taskType: 'form_assistance',
              }),
            }
          );
          await refreshTasks();
          setSelectedTaskId(started.task.id);
          setActiveTask(started.task);
          convId = started.conversationId;
        }

        const tempUserMsg: ConvMessage = {
          id: Date.now(),
          sender: 'user',
          senderName: senderLabel,
          language,
          text: cleaned,
          inputMode: mode,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, tempUserMsg]);
        setTextInput('');
        setPendingVoiceTranscript(null);

        const res = await apiFetch<{ reply: ConvMessage; task: AgentTaskDTO | null }>(
          `/api/agent/conversations/${convId}/message`,
          {
            method: 'POST',
            body: JSON.stringify({
              text: cleaned,
              language,
              autoDetect: autoDetectLanguage,
              inputMode: mode,
            }),
          }
        );
        const replyLang = (res.reply.language as LanguageMode) || language;
        if (autoDetectLanguage && res.reply.language) {
          setLanguage(replyLang);
          setDetectedLangBanner({
            lang: replyLang,
            label:
              replyLang === 'telugu'
                ? 'తెలుగు (Telugu)'
                : replyLang === 'tenglish'
                  ? 'Tenglish (Telugu + English)'
                  : 'English',
          });
        }
        setMessages((prev) => [...prev, res.reply]);
        if (res.task) {
          setActiveTask(res.task);
          setFormEdits(res.task.formSubmission?.filledData ?? {});
          void refreshTasks();
        }
        const replySpeech = res.reply.spokenReply || res.reply.text;
        setLastSpoken(replySpeech);
        if (voiceEnabled && replySpeech) {
          void speak(replySpeech, replyLang);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Message could not be processed.');
      } finally {
        setSending(false);
      }
    },
    [
      activeTask,
      autoDetectLanguage,
      availableTemplates,
      computeMissingRequired,
      createLocalTask,
      formEdits,
      isGuestMode,
      language,
      localMessagesByTask,
      profile?.fullName,
      refreshTasks,
      sending,
      speak,
      stopSpeaking,
      supabaseUser?.email,
      updateLocalTask,
      uploadedDocs,
      useStatelessMode,
      voiceEnabled,
    ]
  );

  const toggleMicrophone = () => {
    if (listening) {
      stopMic();
      return;
    }
    if (speaking || isLoadingAudio) {
      stopSpeaking(); // Interruption handling: stop AI and listen immediately!
    }
    setPendingVoiceTranscript(null);
    clearSpeechError();
    void startMic();
  };

  const handleSaveForm = async () => {
    if (!activeTask?.formSubmission) return;
    setSavingForm(true);
    setError(null);
    if (useStatelessMode) {
      const tpl = availableTemplates.find((t) => t.code === activeTask.formSubmission?.templateCode);
      const missing = computeMissingRequired(tpl, formEdits);
      updateLocalTask(activeTask.id, (prev) => ({
        ...prev,
        currentStage: missing.length === 0 ? 'Review' : 'Filling Form',
        collectedData: { ...formEdits },
        updatedAt: new Date().toISOString(),
        formSubmission: prev.formSubmission
          ? {
              ...prev.formSubmission,
              filledData: { ...formEdits },
              missingFields: missing,
              validationWarnings:
                missing.length > 0 ? [`Please fill required fields: ${missing.join(', ')}`] : [],
            }
          : null,
      }));
      setNotice(
        missing.length === 0
          ? 'Form validated and ready for your review and permission.'
          : `Saved draft. Missing required fields: ${missing.join(', ')}.`
      );
      setSavingForm(false);
      return;
    }
    try {
      const res = await apiFetch<{ task: AgentTaskDTO }>(
        `/api/agent/forms/${activeTask.formSubmission.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ filledData: formEdits }),
        }
      );
      if (res.task) setActiveTask(res.task);
      await refreshTasks();
      setNotice('Form details saved and validated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save form.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleTaskControl = async (action: 'pause' | 'resume' | 'cancel') => {
    if (!activeTask) return;
    if (useStatelessMode) {
      const nextStatus = action === 'pause' ? 'paused' : action === 'resume' ? 'active' : 'cancelled';
      updateLocalTask(activeTask.id, (prev) => ({ ...prev, status: nextStatus }));
      if (action === 'cancel') stopSpeaking();
      setNotice(`Task ${nextStatus}.`);
      return;
    }
    try {
      const res = await apiFetch<{ task: AgentTaskDTO }>(
        `/api/agent/tasks/${activeTask.id}/control`,
        {
          method: 'PATCH',
          body: JSON.stringify({ action }),
        }
      );
      setActiveTask(res.task);
      await refreshTasks();
      if (action === 'cancel') stopSpeaking();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update task.');
    }
  };

  const handleApprovalDecision = async (
    apr: ActionApprovalDTO,
    decision: 'approve' | 'reject' | 'edit' | 'cancel'
  ) => {
    setError(null);
    setNotice(null);

    if (useStatelessMode && activeTask) {
      if (decision === 'approve' && apr.requiresExtraConfirmation && !extraConfirmMap[String(apr.id)]) {
        setError('Please check the authorization confirmation box before approving this action.');
        return;
      }
      const nowIso = new Date().toISOString();
      if (decision === 'edit') {
        const nextText = editApprovalText.trim() || apr.informationToShare;
        updateLocalTask(activeTask.id, (prev) => ({
          ...prev,
          currentStage: 'Awaiting Approval',
          approvals: prev.approvals.map((item) =>
            item.id === apr.id
              ? {
                  ...item,
                  informationToShare: nextText,
                  version: item.version + 1,
                  status: 'pending_approval',
                  logs: [
                    ...(item.logs ?? []),
                    {
                      id: Date.now(),
                      actionPerformed: 'Edited before approval — fresh confirmation required',
                      executionStatus: 'pending',
                      verified: false,
                      verificationDetails: 'Updated summary awaits explicit citizen approval.',
                      createdAt: nowIso,
                    },
                  ],
                }
              : item
          ),
        }));
        setEditingApproval(null);
        setNotice('Details updated. Please review the new version and approve when ready.');
        return;
      }

      if (decision === 'reject' || decision === 'cancel') {
        updateLocalTask(activeTask.id, (prev) => ({
          ...prev,
          status: decision === 'cancel' ? 'cancelled' : prev.status,
          approvals: prev.approvals.map((item) =>
            item.id === apr.id
              ? {
                  ...item,
                  status: decision === 'reject' ? 'rejected' : 'cancelled',
                  decidedAt: nowIso,
                  logs: [
                    ...(item.logs ?? []),
                    {
                      id: Date.now(),
                      actionPerformed: decision === 'reject' ? 'Action rejected by citizen' : 'Process cancelled by citizen',
                      executionStatus: decision,
                      verified: true,
                      verificationDetails: 'No external submission or record change was performed.',
                      createdAt: nowIso,
                    },
                  ],
                }
              : item
          ),
        }));
        setNotice(`Action ${decision === 'reject' ? 'rejected' : 'cancelled'}. Nothing was submitted.`);
        return;
      }

      // Approved
      if (apr.canAutoExecute) {
        const refId = isGuestOnly
          ? `DEMO-AP-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`
          : `AP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const formTpl = activeTask.formSubmission
          ? availableTemplates.find((t) => t.code === activeTask.formSubmission!.templateCode)
          : undefined;
        const merged = { ...(activeTask.formSubmission?.filledData ?? {}), ...formEdits };
        const category = formTpl?.category || 'Other Public Grievances';
        const title =
          merged.title || merged.subject || activeTask.formSubmission?.templateTitle || activeTask.title;
        const description = merged.description || merged.complaint || apr.informationToShare;
        const deptName = TEMPLATE_CAT_TO_DEPT[category] || 'Other Local Authorities';

        if (isGuestOnly) {
          const demoCase: GrievanceDTO = {
            id: refId,
            citizenProfileId: 0,
            citizenName: 'Guest Demo Visitor',
            departmentId: null,
            departmentName: deptName,
            assignedOfficerId: null,
            assignedOfficerName: 'Pending Assignment (Sample)',
            title,
            description,
            category,
            subcategory: formTpl?.title ?? null,
            district: merged.district || 'Visakhapatnam',
            constituency: merged.constituency || 'Demo Constituency',
            ward: merged.ward || 'Ward 01',
            locality: merged.locality || merged.location || 'Sample Locality',
            latitude: null,
            longitude: null,
            priority: 'Normal',
            priorityReason: 'Prepared via AI Voice Assistant in Guest Demo Mode.',
            status: 'AI Analysed',
            rejectionReason: null,
            inputMode: 'voice',
            language,
            aiSummary: `Sample Voice Agent Filing: ${title} (${deptName}).`,
            slaDueAt: null,
            resolvedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
            isDemo: true,
            updates: [
              {
                id: Date.now(),
                grievanceId: refId,
                actorRole: 'citizen',
                actorName: 'Guest Demo Visitor',
                previousStatus: null,
                status: 'Submitted',
                officialRemarks: 'Approved in AI Voice Assistant Guest Demo.',
                isPublicToCitizen: true,
                createdAt: nowIso,
              },
            ],
          };
          addGuestGrievanceDemo(demoCase);
        } else {
          const newTicket: Ticket = {
            id: refId,
            originalComplaint: description,
            description: title,
            category,
            department: deptName,
            district: merged.district || undefined,
            constituency: merged.constituency || undefined,
            ward: merged.ward || 'Unspecified',
            location: merged.locality || merged.location || merged.district || 'Andhra Pradesh',
            priority: 'Normal',
            priorityReason: 'Submitted via PrajaSetu AI Voice Agent after explicit citizen approval.',
            createdAt: nowIso,
            status: 'Pending',
            statusHistory: [
              {
                status: 'Pending',
                timestamp: nowIso,
                note: 'Approved by citizen via AI Voice Agent and verified in My Issues.',
              },
            ],
            isDemo: false,
          };
          addTickets([newTicket]);
        }

        updateLocalTask(activeTask.id, (prev) => ({
          ...prev,
          currentStage: 'Completed',
          status: 'completed',
          grievanceId: refId,
          updatedAt: nowIso,
          formSubmission: prev.formSubmission
            ? { ...prev.formSubmission, filledData: merged, status: 'submitted', referenceNumber: refId }
            : null,
          approvals: prev.approvals.map((item) =>
            item.id === apr.id
              ? {
                  ...item,
                  status: 'approved',
                  decidedAt: nowIso,
                  logs: [
                    ...(item.logs ?? []),
                    {
                      id: Date.now(),
                      actionPerformed: isGuestOnly
                        ? `Demo submission preview verified (${refId})`
                        : `Submitted and verified (${refId})`,
                      executionStatus: 'completed',
                      verified: true,
                      verificationDetails: isGuestOnly
                        ? 'Sample preview saved in Guest Demo session only. Real government records are unaffected.'
                        : 'Saved to your PrajaSetu account under My Issues.',
                      createdAt: nowIso,
                    },
                  ],
                }
              : item
          ),
        }));
        setNotice(
          isGuestOnly
            ? `Demo Submission Preview Verified! Sample ID: ${refId} (real-world filing disabled in Guest Mode)`
            : `Approved, submitted, and verified! Tracking ID: ${refId}`
        );
      } else {
        updateLocalTask(activeTask.id, (prev) => ({
          ...prev,
          currentStage: 'Completed',
          status: 'completed',
          updatedAt: nowIso,
          approvals: prev.approvals.map((item) =>
            item.id === apr.id
              ? {
                  ...item,
                  status: 'approved',
                  decidedAt: nowIso,
                  logs: [
                    ...(item.logs ?? []),
                    {
                      id: Date.now(),
                      actionPerformed: 'Guided manual filing package prepared',
                      executionStatus: 'manual_submission_guided',
                      verified: true,
                      verificationDetails:
                        'External government portal requires your direct OTP/CAPTCHA sign-in. Download your PDF and follow the checklist.',
                      createdAt: nowIso,
                    },
                  ],
                }
              : item
          ),
        }));
        setNotice(
          'Approved for manual filing. Download your draft PDF and complete OTP/verification on the official portal.'
        );
      }
      return;
    }

    try {
      const body: Record<string, unknown> = {
        decision,
        extraConfirmed: Boolean(extraConfirmMap[String(apr.id)]),
      };
      if (decision === 'edit') {
        body.edited = { informationToShare: editApprovalText };
      }
      const res = await apiFetch<{ task: AgentTaskDTO | null }>(
        `/api/agent/approvals/${apr.id}/decision`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        }
      );
      if (res.task) setActiveTask(res.task);
      setEditingApproval(null);
      await Promise.all([refreshTasks(), refreshGrievances()]);
      if (decision === 'approve') {
        setNotice(
          apr.canAutoExecute
            ? 'Action executed and verified in the shared PrajaSetu Government Portal.'
            : 'Approved for manual filing. Download your draft PDF and follow the official portal steps.'
        );
      } else {
        setNotice(`Action ${decision} recorded in the audit log.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval action failed.');
    }
  };

  const handleDocUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingDoc(true);
    setError(null);
    try {
      const [dataUrl, uploaded] = await Promise.all([
        fileToDataUrl(file),
        isGuestOnly
          ? Promise.resolve(null)
          : uploadFileToStorage({
              featureName: 'agent-documents',
              itemId: String(selectedTaskId ?? 'draft'),
              file,
              recordInTable: false,
            }).catch(() => null),
      ]);

      if (profile) {
        const res = await apiFetch<ExtractedDocResult>('/api/agent/upload-document', {
          method: 'POST',
          body: JSON.stringify({
            name: file.name,
            dataUrl,
            storagePath: uploaded?.path,
            sizeBytes: file.size,
            documentType: 'supporting_evidence',
          }),
        });
        setUploadedDocs((prev) => [
          {
            ...res,
            storagePath: uploaded?.path,
            signedUrl: uploaded?.signedUrl,
            recordId: uploaded?.recordId,
          },
          ...prev,
        ]);
        if (res.extraction) {
          setNotice(
            `Extracted "${res.extraction.detectedDocumentType}" details. Please confirm before adding to your form.`
          );
        }
      } else {
        let extraction: ExtractedDocResult['extraction'] = null;
        try {
          const resp = await fetch('/api/agent/public-extract-document', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: file.name, dataUrl, documentType: 'supporting_evidence' }),
          });
          const json = (await resp.json().catch(() => ({}))) as {
            extraction?: ExtractedDocResult['extraction'];
            error?: string;
          };
          if (resp.ok && json.extraction) {
            extraction = json.extraction;
          } else if (json.error) {
            setError(json.error);
          }
        } catch {
          // Non-fatal if extraction endpoint unreachable
        }

        const docRecordId = Date.now();
        setUploadedDocs((prev) => [
          {
            document: { id: docRecordId, originalName: uploaded?.name ?? file.name },
            storagePath: uploaded?.path,
            signedUrl: uploaded?.signedUrl,
            recordId: uploaded?.recordId,
            extraction,
          },
          ...prev,
        ]);

        if (extraction) {
          setNotice(
            `Extracted "${extraction.detectedDocumentType}" details. Please confirm before adding to your form.`
          );
        } else if (uploaded) {
          setNotice(`Uploaded "${uploaded.name}" to private storage.`);
        } else {
          setNotice(`Attached "${file.name}" to this session.`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process uploaded document.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteUploadedDoc = async (item: ExtractedDocResult) => {
    setUploadedDocs((prev) => prev.filter((d) => d.document.id !== item.document.id));
    if (item.storagePath) {
      try {
        await deleteFileFromStorage({ path: item.storagePath, recordId: item.recordId });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not delete document from storage.');
      }
    }
  };

  const confirmExtraction = async (docId: EntityId, fields: Record<string, string>) => {
    if (useStatelessMode) {
      setUploadedDocs((prev) =>
        prev.map((d) =>
          String(d.document.id) === String(docId) && d.extraction
            ? { ...d, extraction: { ...d.extraction, confirmedByCitizen: true } }
            : d
        )
      );
      setFormEdits((prev) => ({ ...prev, ...fields }));
      setNotice('Extracted document details confirmed and added to your draft.');
      return;
    }
    try {
      await apiFetch(`/api/documents/${docId}/confirm-extraction`, { method: 'POST' });
      setUploadedDocs((prev) =>
        prev.map((d) =>
          String(d.document.id) === String(docId) && d.extraction
            ? { ...d, extraction: { ...d.extraction, confirmedByCitizen: true } }
            : d
        )
      );
      setFormEdits((prev) => ({ ...prev, ...fields }));
      setNotice('Extracted document details confirmed and added to your draft.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm document.');
    }
  };

  const exportFilledFormPdf = async () => {
    if (!activeTask?.formSubmission) return;
    const sub = activeTask.formSubmission;
    const text = [
      `${sub.templateTitle}`,
      `Status: ${sub.status}${sub.referenceNumber ? ` | Ref: ${sub.referenceNumber}` : ''}`,
      '',
      ...sub.fieldsSchema.map((f) => `${f.label}: ${formEdits[f.key] || sub.filledData[f.key] || '[Pending]'}`),
    ].join('\n');
    await downloadSingleDocumentPdf({
      caseId: sub.referenceNumber || `DRAFT-${sub.id}`,
      title: sub.templateTitle,
      content: text,
      isTelugu: language === 'telugu',
    });
  };

  const currentStageIndex = activeTask
    ? mapServerStageToNineIndex(activeTask.currentStage)
    : 0;

  return (
    <div className="space-y-6">
      {/* Header & Quick Demo Starters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#102A43]">
            Agentic Voice AI &amp; Autonomous Form Assistant
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Speak or type in Telugu, Tenglish, or English. The assistant gathers details, fills forms
            from conversation or documents, and always asks explicit permission before executing actions.
            {isGuestOnly && (
              <span className="block text-[#0D9488] font-medium mt-1">
                Guest Demo Preview: Test live Voice AI, chat, and form filling freely — approved
                submissions save only as sample records (DEMO-AP-…) in your demo session.
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoDetectLanguage((prev) => !prev)}
            aria-pressed={autoDetectLanguage}
            className={`px-3 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              autoDetectLanguage
                ? 'border-[#0D9488] bg-teal-50 text-[#0F766E]'
                : 'border-slate-300 bg-white text-[#475569]'
            }`}
          >
            Auto-detect: {autoDetectLanguage ? 'On' : 'Off'}
          </button>
          <select
            value={language}
            onChange={(e) => {
              const nextLang = e.target.value as LanguageMode;
              setLanguage(nextLang);
              setAutoDetectLanguage(false);
              setDetectedLangBanner({
                lang: nextLang,
                label:
                  nextLang === 'telugu'
                    ? 'తెలుగు (Telugu)'
                    : nextLang === 'tenglish'
                      ? 'Tenglish (Telugu + English)'
                      : 'English',
              });
            }}
            aria-label="Assistant language"
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-[#102A43]"
          >
            <option value="english">English</option>
            <option value="telugu">తెలుగు (Telugu)</option>
            <option value="tenglish">Tenglish</option>
          </select>
          <button
            type="button"
            onClick={() => void startNewTask()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#102A43] text-white text-xs font-semibold hover:bg-[#1B3A57] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Voice Task
          </button>
        </div>
      </div>

      {/* Automatic Language Detection Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#475569]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-[#102A43]">
            {detectedLangBanner
              ? `Detected: ${detectedLangBanner.label}`
              : autoDetectLanguage
                ? 'Auto-detection active (Telugu, English, or mixed Tenglish)'
                : `Manual language: ${
                    language === 'telugu'
                      ? 'తెలుగు (Telugu)'
                      : language === 'tenglish'
                        ? 'Tenglish'
                        : 'English'
                  }`}
          </span>
        </div>
        <span className="text-[11px] text-[#64748B]">
          Switch language anytime — voice replies use natural Telugu &amp; English speech.
        </span>
      </div>

      {/* Template Quick Launchers */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {availableTemplates.map((tpl) => (
          <button
            key={tpl.code}
            type="button"
            onClick={() => void startNewTask(tpl.code)}
            className="text-left bg-white border border-slate-200 hover:border-[#0D9488] rounded-xl p-3.5 transition-colors cursor-pointer"
          >
            <p className="text-[10px] font-semibold text-[#0D9488] uppercase tracking-wider">
              {tpl.apiConnected ? 'Direct Filing' : 'Guided Draft'}
            </p>
            <p className="text-xs font-bold text-[#102A43] mt-1 line-clamp-2">{tpl.title}</p>
            <p className="text-[11px] text-[#64748B] mt-1">{tpl.category}</p>
          </button>
        ))}
      </div>

      {(error || speechError || ttsError || voiceNotice) && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            error || speechError || ttsError
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span>{error || speechError || ttsError || voiceNotice}</span>
          <div className="flex items-center gap-2 shrink-0">
            {speechError && (
              <button
                type="button"
                onClick={retryMic}
                className="px-2.5 py-1 rounded-lg bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
              >
                Retry Mic
              </button>
            )}
            {(ttsError || voiceNotice) && lastSpoken && (
              <button
                type="button"
                onClick={() => {
                  clearTtsError();
                  repeatSpeaking();
                }}
                className="px-2.5 py-1 rounded-lg bg-[#102A43] text-white text-[11px] font-semibold cursor-pointer"
              >
                Retry Voice
              </button>
            )}
          </div>
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-900">
          {notice}
        </div>
      )}

      {/* 8-Stage Visual Task Progression */}
      {activeTask && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-[#0D9488]">
                Active Task · {activeTask.status.toUpperCase()}
              </p>
              <h3 className="text-sm font-bold text-[#102A43]">{activeTask.title}</h3>
            </div>
            <div className="flex items-center gap-2">
              {activeTask.status === 'active' && (
                <button
                  type="button"
                  onClick={() => void handleTaskControl('pause')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" /> Pause
                </button>
              )}
              {activeTask.status === 'paused' && (
                <button
                  type="button"
                  onClick={() => void handleTaskControl('resume')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-300 bg-teal-50 text-xs text-teal-800 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" /> Resume
                </button>
              )}
              {activeTask.status !== 'cancelled' && activeTask.status !== 'completed' && (
                <button
                  type="button"
                  onClick={() => void handleTaskControl('cancel')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" /> Cancel
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
            {NINE_TASK_STAGES.map((stage, idx) => {
              const done = activeTask.status === 'completed' || idx < currentStageIndex;
              const current = activeTask.status !== 'completed' && idx === currentStageIndex;
              return (
                <div
                  key={stage.key}
                  className={`rounded-lg px-2 py-2 border text-[11px] font-medium leading-tight ${
                    done
                      ? 'bg-teal-50 border-teal-200 text-teal-900'
                      : current
                        ? 'bg-[#102A43] border-[#102A43] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  <span className="block text-[9px] opacity-75">Step {idx + 1}</span>
                  {stage.label}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split Workspace: Voice Chat | Form + Docs + Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Voice & Text Conversation */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden h-[680px]">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
            <div className="flex items-center gap-2 flex-wrap">
              <Bot className="w-4 h-4 text-[#0D9488]" />
              <span className="text-xs font-bold text-[#102A43]">Live Voice Conversation</span>
              {listening && (
                <span className="text-[11px] font-semibold text-red-600 tabular-nums">
                  ● Listening ({Math.max(1, Math.round(recordingDurationMs / 1000))}s)
                </span>
              )}
              {isTranscribing && (
                <span className="text-[11px] font-semibold text-amber-700">Transcribing speech…</span>
              )}
              {sending && <span className="text-[11px] font-semibold text-amber-700">Thinking…</span>}
              {isLoadingAudio && (
                <span className="text-[11px] font-semibold text-[#0D9488]">Preparing voice…</span>
              )}
              {speaking && (
                <span className="text-[11px] font-semibold text-[#0D9488]">
                  {isPaused ? 'Voice Paused' : 'AI Speaking…'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (speaking || isLoadingAudio) stopSpeaking();
                  setVoiceEnabled((v) => !v);
                }}
                title={voiceEnabled ? 'Mute AI voice output' : 'Unmute AI voice output'}
                aria-label={voiceEnabled ? 'Mute AI voice output' : 'Unmute AI voice output'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-red-600" />}
                <span>{voiceEnabled ? 'Mute' : 'Muted'}</span>
              </button>
              {lastSpoken && (
                <button
                  type="button"
                  onClick={() => repeatSpeaking()}
                  disabled={isLoadingAudio}
                  title="Repeat last AI reply"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-700 hover:bg-slate-200 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Repeat</span>
                </button>
              )}
              {speaking && (
                <button
                  type="button"
                  onClick={() => (isPaused ? void resumeSpeaking() : pauseSpeaking())}
                  title={isPaused ? 'Resume AI speaking' : 'Pause AI speaking'}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  <span>{isPaused ? 'Resume' : 'Pause'}</span>
                </button>
              )}
              {(speaking || isLoadingAudio) && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  title="Stop AI speaking"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-4">
                <div className="w-16 h-16 rounded-full bg-teal-50 border border-teal-200 flex items-center justify-center">
                  <Mic className="w-7 h-7 text-[#0D9488]" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#102A43]">
                    Speak or try Telugu, English, or Tenglish
                  </p>
                  <p className="text-xs text-[#64748B] max-w-sm">
                    Tap the microphone to speak naturally. You can review and edit your recognized words before sending.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2 w-full max-w-md text-left">
                  <button
                    type="button"
                    onClick={() =>
                      void sendMessage('మా ప్రాంతంలో గత ఐదు రోజులుగా నీళ్లు రావడం లేదు.', 'text')
                    }
                    className="rounded-xl border border-slate-200 hover:border-[#0D9488] bg-slate-50 px-3 py-2 text-xs text-[#102A43] cursor-pointer"
                  >
                    <span className="font-semibold text-[#0D9488] block text-[10px]">తెలుగు (Telugu)</span>
                    మా ప్రాంతంలో గత ఐదు రోజులుగా నీళ్లు రావడం లేదు.
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void sendMessage('There has been no water supply in my area for the last five days.', 'text')
                    }
                    className="rounded-xl border border-slate-200 hover:border-[#0D9488] bg-slate-50 px-3 py-2 text-xs text-[#102A43] cursor-pointer"
                  >
                    <span className="font-semibold text-[#0D9488] block text-[10px]">English</span>
                    There has been no water supply in my area for the last five days.
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void sendMessage('మా area లో electricity problem ఉంది, yesterday నుంచి power లేదు.', 'text')
                    }
                    className="rounded-xl border border-slate-200 hover:border-[#0D9488] bg-slate-50 px-3 py-2 text-xs text-[#102A43] cursor-pointer"
                  >
                    <span className="font-semibold text-[#0D9488] block text-[10px]">Tenglish (Mixed Telugu + English)</span>
                    మా area లో electricity problem ఉంది, yesterday నుంచి power లేదు.
                  </button>
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.sender === 'user'
                        ? 'bg-[#102A43] text-white'
                        : 'bg-slate-100 text-[#172B4D] border border-slate-200'
                    }`}
                  >
                    <p className="text-[10px] opacity-70 font-semibold mb-1">
                      {m.senderName} {m.inputMode === 'voice' ? '· Voice' : ''}
                    </p>
                    {m.text}
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Live Listening Preview / Editable Voice Transcript Confirmation */}
          {(listening || isTranscribing || pendingVoiceTranscript) && (
            <div className="px-3.5 py-2.5 border-t border-teal-200 bg-teal-50/70 space-y-2">
              {listening && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#0F766E]">
                    <span>Listening in Telugu / English / Tenglish…</span>
                    <span className="tabular-nums">{Math.max(1, Math.round(recordingDurationMs / 1000))}s</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-teal-100 overflow-hidden">
                    <div
                      className="h-full bg-[#0D9488] transition-all duration-100"
                      style={{ width: `${Math.max(8, audioLevel)}%` }}
                    />
                  </div>
                  {interimTranscript && (
                    <p className="text-xs text-[#102A43] bg-white border border-teal-200 rounded-lg px-2.5 py-1.5">
                      {interimTranscript}
                    </p>
                  )}
                </div>
              )}
              {isTranscribing && (
                <p className="text-xs font-medium text-[#102A43]">
                  Converting your voice recording into Telugu / English text…
                </p>
              )}
              {pendingVoiceTranscript && !listening && !isTranscribing && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#102A43]">
                      Review &amp; Edit Speech ({pendingVoiceTranscript.languageLabel})
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingVoiceTranscript(null)}
                      className="text-slate-600 hover:text-red-700 cursor-pointer"
                    >
                      Discard
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={pendingVoiceTranscript.text}
                    onChange={(e) =>
                      setPendingVoiceTranscript((prev) =>
                        prev ? { ...prev, text: e.target.value } : null
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg border border-teal-300 bg-white text-xs text-[#102A43] focus:outline-none focus:border-[#0D9488]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={sending || !pendingVoiceTranscript.text.trim()}
                      onClick={() => void sendMessage(pendingVoiceTranscript.text, 'voice')}
                      className="px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Confirm &amp; Send
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTextInput(pendingVoiceTranscript.text);
                        setPendingVoiceTranscript(null);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[#102A43] text-xs font-medium cursor-pointer"
                    >
                      Move to Input Box
                    </button>
                    <button
                      type="button"
                      onClick={toggleMicrophone}
                      className="px-3 py-1.5 rounded-lg border border-teal-300 bg-white text-[#0F766E] text-xs font-medium cursor-pointer"
                    >
                      Re-record
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Large Voice & Text Input Bar */}
          <div className="p-3.5 border-t border-slate-200 bg-slate-50 space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMicrophone}
                disabled={!speechSupported || isTranscribing}
                title={
                  listening
                    ? 'Stop recording and transcribe'
                    : speechSupported
                      ? 'Speak in Telugu, English, or Tenglish'
                      : 'Microphone not supported in this browser'
                }
                className={`shrink-0 w-12 h-12 rounded-full flex items-center justify-center text-white transition-all cursor-pointer disabled:opacity-50 ${
                  listening
                    ? 'bg-red-600 ring-4 ring-red-200 animate-pulse'
                    : 'bg-[#0D9488] hover:bg-[#0F766E]'
                }`}
              >
                {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(textInput, 'text');
                  }
                }}
                placeholder={
                  listening
                    ? 'Speaking… tap red mic button when finished'
                    : isTranscribing
                      ? 'Transcribing your voice…'
                      : 'Tap mic or type in తెలుగు / English / Tenglish…'
                }
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#0D9488]"
              />
              <button
                type="button"
                disabled={sending || !textInput.trim()}
                onClick={() => void sendMessage(textInput, 'text')}
                className="shrink-0 w-11 h-11 rounded-xl bg-[#102A43] hover:bg-[#1B3A57] text-white flex items-center justify-center disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#64748B] px-1">
              <span>
                {listening
                  ? 'Speak clearly, then tap mic again to transcribe & review'
                  : 'Tap mic to speak (auto-detects Telugu, English & Tenglish)'}
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingDoc}
                className="inline-flex items-center gap-1 text-[#0D9488] font-semibold hover:underline cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploadingDoc ? 'Extracting…' : 'Upload Document'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => {
                  void handleDocUpload(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        </div>

        {/* Right: Autonomous Form Filling, Document Extractions & Permission Cards */}
        <div className="lg:col-span-6 space-y-5">
          {/* Permission Approval Cards */}
          {activeTask?.approvals && activeTask.approvals.length > 0 && (
            <div className="space-y-3">
              {activeTask.approvals.map((apr) => (
                <div
                  key={apr.id}
                  className={`rounded-2xl border p-5 space-y-3 ${
                    apr.status === 'pending_approval'
                      ? 'bg-amber-50/60 border-amber-300'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <ShieldCheck
                        className={`w-5 h-5 shrink-0 mt-0.5 ${
                          apr.status === 'pending_approval' ? 'text-amber-700' : 'text-[#0D9488]'
                        }`}
                      />
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                          Permission Request (v{apr.version}) · {apr.status.replace(/_/g, ' ')}
                        </p>
                        <h4 className="text-sm font-bold text-[#102A43]">{apr.title}</h4>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-[#334155]">{apr.summary}</p>
                  <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-1.5 text-xs">
                    <p>
                      <span className="font-semibold text-[#102A43]">Destination:</span>{' '}
                      {apr.destination}
                    </p>
                    <p>
                      <span className="font-semibold text-[#102A43]">Information to share:</span>{' '}
                      <span className="text-[#475569]">{apr.informationToShare}</span>
                    </p>
                    {!apr.canAutoExecute && (
                      <p className="text-amber-800 font-medium pt-1">
                        Notice: External portal API is not connected. Approval prepares your official
                        draft package and manual filing checklist — it never bypasses OTP or CAPTCHA.
                      </p>
                    )}
                    {apr.manualSteps.length > 0 && (
                      <ol className="list-decimal list-inside text-[11px] text-[#475569] pt-1 space-y-0.5">
                        {apr.manualSteps.map((st, idx) => (
                          <li key={idx}>{st}</li>
                        ))}
                      </ol>
                    )}
                  </div>

                  {apr.status === 'pending_approval' && editingApproval?.id === apr.id ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={editApprovalText}
                        onChange={(e) => setEditApprovalText(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleApprovalDecision(apr, 'edit')}
                          className="px-3 py-1.5 rounded-lg bg-[#102A43] text-white text-xs font-semibold cursor-pointer"
                        >
                          Save Edit (Requires Fresh Approval)
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingApproval(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    apr.status === 'pending_approval' && (
                      <div className="space-y-2.5">
                        {apr.requiresExtraConfirmation && (
                          <label className="flex items-start gap-2 text-xs text-[#102A43] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(extraConfirmMap[String(apr.id)])}
                              onChange={(e) =>
                                setExtraConfirmMap((prev) => ({
                                  ...prev,
                                  [String(apr.id)]: e.target.checked,
                                }))
                              }
                              className="mt-0.5"
                            />
                            <span>
                              I have reviewed the information above and explicitly authorize this action.
                            </span>
                          </label>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleApprovalDecision(apr, 'approve')}
                            className="px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingApproval(apr);
                              setEditApprovalText(apr.informationToShare);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-[#102A43] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Edit Before Approval
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApprovalDecision(apr, 'reject')}
                            className="px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 cursor-pointer"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApprovalDecision(apr, 'cancel')}
                            className="px-3 py-2 rounded-lg text-xs text-slate-600 hover:underline cursor-pointer"
                          >
                            Cancel Process
                          </button>
                        </div>
                      </div>
                    )
                  )}

                  {apr.logs && apr.logs.length > 0 && (
                    <div className="border-t border-slate-200 pt-2.5 space-y-1">
                      {apr.logs.map((log) => (
                        <div key={log.id} className="text-[11px] text-[#334155] flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#0D9488] shrink-0 mt-0.5" />
                          <span>
                            <strong>{log.actionPerformed}</strong>
                            {log.verificationDetails ? ` — ${log.verificationDetails}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Extracted Document Confirmations */}
          {uploadedDocs.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <h4 className="text-xs font-bold text-[#102A43] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#0D9488]" />
                Uploaded Document Intelligence
              </h4>
              {uploadedDocs.map((item) => (
                <div key={item.document.id} className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#102A43] truncate">{item.document.originalName}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-medium text-[#0D9488]">
                        {item.extraction?.detectedDocumentType || 'Uploaded'}
                      </span>
                      {item.signedUrl && (
                        <a
                          href={item.signedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10px] font-semibold text-[#102A43] underline"
                        >
                          View
                        </a>
                      )}
                      {item.storagePath && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteUploadedDoc(item)}
                          className="text-[10px] font-semibold text-red-700 hover:underline cursor-pointer"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                  {item.extraction && (
                    <>
                      <p className="text-[#475569]">{item.extraction.summary}</p>
                      {Object.keys(item.extraction.extractedFields).length > 0 && (
                        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                          {Object.entries(item.extraction.extractedFields).map(([k, v]) => (
                            <div key={k} className="bg-white border border-slate-200 rounded px-2 py-1">
                              <span className="text-[#64748B]">{k}:</span>{' '}
                              <span className="font-medium text-[#102A43]">{v}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {item.extraction.inconsistencies.length > 0 && (
                        <p className="text-amber-800 text-[11px]">
                          Check: {item.extraction.inconsistencies.join('; ')}
                        </p>
                      )}
                      {!item.extraction.confirmedByCitizen ? (
                        <button
                          type="button"
                          onClick={() =>
                            void confirmExtraction(item.document.id, item.extraction!.extractedFields)
                          }
                          className="px-3 py-1 rounded-lg bg-[#0D9488] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Confirm Extracted Details
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-teal-700">✓ Confirmed by citizen</span>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Auto-Populated Form Panel */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#102A43]">
                  {activeTask?.formSubmission?.templateTitle || 'Autonomous Form Filling Preview'}
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {activeTask?.formSubmission
                    ? activeTask.formSubmission.apiConnected
                      ? 'Connected to PrajaSetu Government Portal for direct submission after your approval.'
                      : 'External official portal — draft & PDF package prepared for manual filing.'
                    : 'Tell the assistant which service or issue you need help with to auto-select the matching form.'}
                </p>
              </div>
              {activeTask?.formSubmission && (
                <button
                  type="button"
                  onClick={() => void exportFilledFormPdf()}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-[#102A43] hover:bg-slate-50 cursor-pointer"
                >
                  Download PDF
                </button>
              )}
            </div>

            {activeTask?.formSubmission?.referenceNumber && (
              <div className="rounded-xl bg-teal-50 border border-teal-200 p-3 flex items-center justify-between gap-3">
                <div className="text-xs text-teal-900">
                  <strong>Submitted Reference:</strong> {activeTask.formSubmission.referenceNumber}
                </div>
                {onOpenGrievance && (
                  <button
                    type="button"
                    onClick={() => onOpenGrievance(activeTask.formSubmission!.referenceNumber!)}
                    className="text-xs font-semibold text-[#0D9488] underline cursor-pointer"
                  >
                    Track Grievance
                  </button>
                )}
              </div>
            )}

            {activeTask?.formSubmission?.validationWarnings &&
              activeTask.formSubmission.validationWarnings.length > 0 && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <ul className="list-disc list-inside space-y-0.5">
                    {activeTask.formSubmission.validationWarnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

            {activeTask?.formSubmission ? (
              <div className="space-y-3">
                {activeTask.formSubmission.fieldsSchema.map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      {field.label} {field.required && <span className="text-red-600">*</span>}
                    </label>
                    {field.type === 'textarea' ? (
                      <textarea
                        rows={2}
                        value={formEdits[field.key] ?? ''}
                        onChange={(e) =>
                          setFormEdits((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    ) : field.type === 'select' ? (
                      <select
                        value={formEdits[field.key] ?? ''}
                        onChange={(e) =>
                          setFormEdits((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                      >
                        <option value="">Select…</option>
                        {(field.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                        value={formEdits[field.key] ?? ''}
                        onChange={(e) =>
                          setFormEdits((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    )}
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    disabled={savingForm}
                    onClick={() => void handleSaveForm()}
                    className="px-4 py-2 rounded-lg bg-[#102A43] text-white text-xs font-semibold hover:bg-[#1B3A57] cursor-pointer disabled:opacity-50"
                  >
                    {savingForm ? 'Saving…' : 'Save & Validate Form'}
                  </button>
                  {activeTask.formSubmission.officialPortalUrl && (
                    <a
                      href={activeTask.formSubmission.officialPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0D9488] hover:underline"
                    >
                      Official Portal <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#64748B] py-4">
                Start a voice conversation or choose one of the form cards above to see fields
                populated automatically.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Previous Task History */}
      {displayedTasks.length > 1 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <p className="text-xs font-bold text-[#102A43]">Recent AI Task Sessions</p>
          <div className="flex flex-wrap gap-2">
            {displayedTasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTaskId(t.id)}
                className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
                  selectedTaskId === t.id
                    ? 'bg-[#102A43] text-white border-[#102A43]'
                    : 'bg-slate-50 text-[#334155] border-slate-200 hover:border-[#0D9488]'
                }`}
              >
                {t.title} · {t.currentStage}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
