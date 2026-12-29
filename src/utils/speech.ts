import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageMode } from '../types';

export type MicPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

const MAX_TTS_CACHE_ITEMS = 24;
const ttsAudioCache = new Map<string, string>();
let activeGlobalAudio: HTMLAudioElement | null = null;
let activeGlobalAbort: AbortController | null = null;

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && typeof Audio !== 'undefined';
}

export function isMediaRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

export function stopSpeaking(): void {
  if (activeGlobalAbort) {
    activeGlobalAbort.abort();
    activeGlobalAbort = null;
  }
  if (activeGlobalAudio) {
    try {
      activeGlobalAudio.pause();
      activeGlobalAudio.currentTime = 0;
      activeGlobalAudio.src = '';
    } catch {
      // Ignore cleanup errors
    }
    activeGlobalAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser speech synthesis cancel errors
    }
  }
}

function setCachedTtsAudio(key: string, base64: string): void {
  if (ttsAudioCache.size >= MAX_TTS_CACHE_ITEMS) {
    const oldest = ttsAudioCache.keys().next().value;
    if (oldest) ttsAudioCache.delete(oldest);
  }
  ttsAudioCache.set(key, base64);
}

function cleanSpeechText(text: string): string {
  return text
    .replace(/[*#`_{}[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1500);
}

export function useSpeechOutput() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSpokenRef = useRef<{ text: string; language: LanguageMode; id: string } | null>(null);
  const supported = isSpeechSynthesisSupported();

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const stop = useCallback(() => {
    stopSpeaking();
    audioRef.current = null;
    setIsLoadingAudio(false);
    setIsSpeaking(false);
    setIsPaused(false);
    setActiveId(null);
  }, []);

  const pause = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
      setIsPaused(true);
    }
  }, []);

  const resume = useCallback(async () => {
    const audio = audioRef.current;
    if (audio && audio.paused) {
      try {
        await audio.play();
        setIsPaused(false);
        setIsSpeaking(true);
      } catch {
        setVoiceNotice('Unable to resume audio playback. Click Repeat to play again.');
      }
    }
  }, []);

  const playWavBase64 = useCallback((audioBase64: string, id: string) => {
    stopSpeaking();
    const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
    audioRef.current = audio;
    activeGlobalAudio = audio;

    audio.onplay = () => {
      setIsLoadingAudio(false);
      setIsSpeaking(true);
      setIsPaused(false);
      setActiveId(id);
    };
    audio.onpause = () => {
      if (!audio.ended && audio.currentTime > 0 && audio.currentTime < (audio.duration || Infinity)) {
        setIsPaused(true);
      }
    };
    audio.onended = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
      if (activeGlobalAudio === audio) {
        activeGlobalAudio = null;
      }
      setIsSpeaking(false);
      setIsPaused(false);
      setActiveId(null);
    };
    audio.onerror = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
      setIsLoadingAudio(false);
      setIsSpeaking(false);
      setIsPaused(false);
      setActiveId(null);
      setError('Audio playback failed on this device. Please try Repeat.');
    };

    void audio.play().catch(() => {
      setIsLoadingAudio(false);
      setIsSpeaking(false);
      setIsPaused(false);
      setVoiceNotice('Browser paused automatic audio playback. Click Repeat to listen.');
    });
  }, []);

  const speak = useCallback(
    async (text: string, language: LanguageMode, id = 'default') => {
      setVoiceNotice(null);
      setError(null);
      if (!supported) {
        setError('Audio playback is not supported in this browser.');
        return;
      }
      const cleanText = cleanSpeechText(text);
      if (!cleanText) return;

      lastSpokenRef.current = { text: cleanText, language, id };

      const cacheKey = `${language}:${cleanText}`;
      const cached = ttsAudioCache.get(cacheKey);
      if (cached) {
        playWavBase64(cached, id);
        return;
      }

      stopSpeaking();
      const controller = new AbortController();
      activeGlobalAbort = controller;
      setIsLoadingAudio(true);
      setIsSpeaking(false);
      setIsPaused(false);
      setActiveId(id);

      try {
        const res = await fetch('/api/speech/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: cleanText, language }),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => ({}))) as {
          audioBase64?: string;
          error?: string;
        };

        if (controller.signal.aborted) return;

        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || 'Could not generate natural voice audio right now.');
        }

        setCachedTtsAudio(cacheKey, data.audioBase64);
        playWavBase64(data.audioBase64, id);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to generate voice output right now. Please try again.';
        setError(message);
        setVoiceNotice(message);
        setIsLoadingAudio(false);
        setIsSpeaking(false);
        setIsPaused(false);
        setActiveId(null);
      } finally {
        if (activeGlobalAbort === controller) {
          activeGlobalAbort = null;
        }
      }
    },
    [playWavBase64, supported]
  );

  const repeat = useCallback(() => {
    if (!lastSpokenRef.current) return;
    const { text, language, id } = lastSpokenRef.current;
    void speak(text, language, id);
  }, [speak]);

  return {
    speak,
    repeat,
    stop,
    pause,
    resume,
    isSpeaking,
    isPaused,
    isLoadingAudio,
    activeId,
    voiceNotice,
    error,
    clearError: () => {
      setError(null);
      setVoiceNotice(null);
    },
    supported,
  };
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read recorded audio data.'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function detectClientSpeechLanguage(text: string): { lang: LanguageMode; label: string } {
  const teluguChars = text.match(/[\u0C00-\u0C7F]/g) ?? [];
  const latinWords = text.match(/[A-Za-z]{2,}/g) ?? [];
  if (teluguChars.length > 0) {
    if (latinWords.length >= 2) {
      return { lang: 'tenglish', label: 'Tenglish (Telugu + English)' };
    }
    return { lang: 'telugu', label: 'తెలుగు (Telugu)' };
  }
  return { lang: 'english', label: 'English' };
}

function encodeMono16BitWav(samples: Float32Array, sampleRate: number): Blob {
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function prepareAudioForTranscription(
  blob: Blob,
  mimeType: string
): Promise<{ blob: Blob; mimeType: string; isDigitalSilence: boolean }> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    return { blob, mimeType, isDigitalSilence: false };
  }

  let ctx: AudioContext | null = null;
  try {
    const arrayBuffer = await blob.arrayBuffer();
    ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const channel = rendered.getChannelData(0);

    let peak = 0;
    for (let i = 0; i < channel.length; i++) {
      const abs = Math.abs(channel[i]);
      if (abs > peak) peak = abs;
    }

    if (peak < 0.0005) {
      return { blob, mimeType, isDigitalSilence: true };
    }

    // Gently normalize soft microphone voices so Gemini STT transcribes clearly
    const samples = new Float32Array(channel.length);
    const gain = peak < 0.65 ? Math.min(10, 0.72 / peak) : 1;
    for (let i = 0; i < channel.length; i++) {
      samples[i] = Math.max(-1, Math.min(1, channel[i] * gain));
    }
    const wavBlob = encodeMono16BitWav(samples, targetRate);
    return { blob: wavBlob, mimeType: 'audio/wav', isDigitalSilence: false };
  } catch {
    return { blob, mimeType, isDigitalSilence: false };
  } finally {
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
  }
}

export function useSpeechRecognition(params: {
  language: LanguageMode;
  autoDetect?: boolean;
  onFinalTranscript: (chunk: string, meta?: { detectedLanguage: LanguageMode; languageLabel: string; durationMs: number }) => void;
  onDetectedLanguage?: (lang: LanguageMode, label: string) => void;
}) {
  const { language, autoDetect = true, onFinalTranscript, onDetectedLanguage } = params;

  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [detectedLanguage, setDetectedLanguage] = useState<LanguageMode | null>(null);
  const [detectedLanguageLabel, setDetectedLanguageLabel] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<MicPermissionState>(
    isMediaRecordingSupported() || getSpeechRecognitionCtor() ? 'prompt' : 'unsupported'
  );
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const interimRecognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const lastAudioRef = useRef<{ blob: Blob; mimeType: string; durationMs: number } | null>(null);
  const livePreviewFallbackRef = useRef<string>('');
  const isStoppingRef = useRef(false);

  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;
  const onDetectedRef = useRef(onDetectedLanguage);
  onDetectedRef.current = onDetectedLanguage;

  const supported = isMediaRecordingSupported() || getSpeechRecognitionCtor() !== null;

  const cleanupRecordingResources = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (interimRecognitionRef.current) {
      try {
        interimRecognitionRef.current.abort();
      } catch {
        // Ignore interim caption abort errors
      }
      interimRecognitionRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const transcribeRecordedBlob = useCallback(
    async (blob: Blob, mimeType: string, recordedMs: number) => {
      const liveFallback = livePreviewFallbackRef.current.trim();
      const deliverTranscript = (text: string, nextLang: LanguageMode, nextLabel: string) => {
        lastAudioRef.current = null;
        setDetectedLanguage(nextLang);
        setDetectedLanguageLabel(nextLabel);
        onDetectedRef.current?.(nextLang, nextLabel);
        onFinalRef.current(text.trim(), {
          detectedLanguage: nextLang,
          languageLabel: nextLabel,
          durationMs: recordedMs,
        });
      };

      if (blob.size < 400 || recordedMs < 350) {
        if (liveFallback) {
          const detected = detectClientSpeechLanguage(liveFallback);
          deliverTranscript(liveFallback, detected.lang, detected.label);
          return;
        }
        setError('Recording was too short. Hold or speak for at least 1 second, then tap Stop.');
        return;
      }

      setIsTranscribing(true);
      setError(null);
      try {
        const prepared = await prepareAudioForTranscription(blob, mimeType || 'audio/webm');
        if (prepared.isDigitalSilence) {
          if (liveFallback) {
            const detected = detectClientSpeechLanguage(liveFallback);
            deliverTranscript(liveFallback, detected.lang, detected.label);
            return;
          }
          setError(
            'No sound was captured from your microphone. Please check if your mic is muted and tap Retry Mic.'
          );
          return;
        }

        const audioBase64 = await blobToBase64(prepared.blob);
        const res = await fetch('/api/speech/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: prepared.mimeType,
            hintLanguage: autoDetect ? 'auto' : language,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          transcript?: string;
          detectedLanguage?: LanguageMode;
          languageLabel?: string;
          noSpeech?: boolean;
          message?: string;
          error?: string;
        };

        if (!res.ok) {
          if (liveFallback) {
            const detected = detectClientSpeechLanguage(liveFallback);
            deliverTranscript(liveFallback, detected.lang, detected.label);
            return;
          }
          throw new Error(
            data.error || 'Could not convert your speech to text. Please click Retry Mic or type below.'
          );
        }

        if (data.noSpeech || !data.transcript?.trim()) {
          if (liveFallback) {
            const detected = detectClientSpeechLanguage(liveFallback);
            deliverTranscript(liveFallback, detected.lang, detected.label);
            return;
          }
          setError(
            data.message ||
              'No clear speech was detected in the recording. Please speak closer to the microphone and tap Retry Mic.'
          );
          return;
        }

        const nextLang: LanguageMode = data.detectedLanguage || language;
        const nextLabel =
          data.languageLabel ||
          (nextLang === 'telugu'
            ? 'తెలుగు (Telugu)'
            : nextLang === 'tenglish'
              ? 'Tenglish (Telugu + English)'
              : 'English');

        deliverTranscript(data.transcript, nextLang, nextLabel);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Speech transcription failed. Please click Retry Mic or type your message.'
        );
      } finally {
        setIsTranscribing(false);
        setInterimTranscript('');
        livePreviewFallbackRef.current = '';
      }
    },
    [autoDetect, language]
  );

  const stopListening = useCallback(() => {
    if (!isListening || isStoppingRef.current) return;
    isStoppingRef.current = true;
    setIsListening(false);

    if (interimRecognitionRef.current) {
      try {
        interimRecognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }

    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        cleanupRecordingResources();
        isStoppingRef.current = false;
      }
    } else {
      cleanupRecordingResources();
      isStoppingRef.current = false;
    }
  }, [cleanupRecordingResources, isListening]);

  const startListening = useCallback(async () => {
    if (isListening || isTranscribing) return;
    setError(null);
    setInterimTranscript('');
    livePreviewFallbackRef.current = '';
    lastAudioRef.current = null;
    isStoppingRef.current = false;

    stopSpeaking();

    if (!isMediaRecordingSupported()) {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setPermissionState('unsupported');
        setError('Microphone recording is not supported in this browser. Please type your message below.');
        return;
      }
      // Browser-only fallback if MediaRecorder is unavailable
      const recognition = new Ctor();
      recognition.lang = language === 'telugu' ? 'te-IN' : 'en-IN';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const t = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) finalText += `${t.trim()} `;
          else interim += t;
        }
        setInterimTranscript(interim);
        if (finalText.trim()) onFinalRef.current(finalText.trim());
      };
      recognition.onerror = (event) => {
        setError(
          event.error === 'not-allowed'
            ? 'Microphone permission was denied. Please enable mic access and click Retry.'
            : 'Voice input stopped unexpectedly. Please try again.'
        );
        setIsListening(false);
      };
      recognition.onend = () => {
        setIsListening(false);
        setInterimTranscript('');
      };
      interimRecognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      setPermissionState('granted');
      streamRef.current = stream;
      chunksRef.current = [];
      startTimeRef.current = Date.now();
      setDurationMs(0);

      // Live audio level meter
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          let lastSampleAt = 0;
          const sampleLevel = (ts: number) => {
            if (ts - lastSampleAt > 80) {
              lastSampleAt = ts;
              analyser.getByteFrequencyData(dataArray);
              let sum = 0;
              for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
              const avg = sum / dataArray.length;
              setAudioLevel(Math.min(100, Math.round((avg / 96) * 100)));
            }
            meterRafRef.current = requestAnimationFrame(sampleLevel);
          };
          meterRafRef.current = requestAnimationFrame(sampleLevel);
        } catch {
          // Non-fatal if Web Audio meter unavailable
        }
      }

      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startTimeRef.current;
        setDurationMs(elapsed);
        if (elapsed >= 90_000) {
          stopListening();
        }
      }, 250);

      // Optional live interim captions via browser Web Speech while MediaRecorder captures clean audio for Gemini
      const Ctor = getSpeechRecognitionCtor();
      if (Ctor) {
        try {
          const rec = new Ctor();
          rec.lang = language === 'telugu' ? 'te-IN' : 'en-IN';
          rec.continuous = true;
          rec.interimResults = true;
          rec.maxAlternatives = 1;
          rec.onresult = (event) => {
            let finalParts = '';
            let interim = '';
            for (let i = 0; i < event.results.length; i++) {
              const t = event.results[i][0]?.transcript ?? '';
              if (event.results[i].isFinal) finalParts += `${t.trim()} `;
              else interim += t;
            }
            const combined = `${finalParts}${interim}`.trim();
            livePreviewFallbackRef.current = combined;
            setInterimTranscript(combined);
          };
          rec.onerror = () => {
            // Never surface interim caption errors; MediaRecorder + Gemini STT is primary
          };
          interimRecognitionRef.current = rec;
          rec.start();
        } catch {
          // Ignore interim speech recognition start issues
        }
      }

      const preferredMime = pickSupportedRecorderMime();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const recordedMs = Date.now() - startTimeRef.current;
        const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        recorderRef.current = null;
        isStoppingRef.current = false;
        cleanupRecordingResources();
        lastAudioRef.current = { blob, mimeType, durationMs: recordedMs };
        void transcribeRecordedBlob(blob, mimeType, recordedMs);
      };

      recorder.start();
      setIsListening(true);
    } catch (err) {
      cleanupRecordingResources();
      setIsListening(false);
      isStoppingRef.current = false;
      const domErr = err as { name?: string };
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setPermissionState('denied');
        setError(
          'Microphone permission was denied. Please allow microphone access in your browser bar, then tap Retry.'
        );
      } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
        setError('No working microphone was detected on this device. Please connect a mic or type below.');
      } else {
        setError('Could not start microphone recording. Please check mic permissions and tap Retry.');
      }
    }
  }, [cleanupRecordingResources, isListening, isTranscribing, language, stopListening, transcribeRecordedBlob]);

  const retry = useCallback(() => {
    setError(null);
    if (lastAudioRef.current) {
      const { blob, mimeType, durationMs: ms } = lastAudioRef.current;
      void transcribeRecordedBlob(blob, mimeType, ms);
      return;
    }
    void startListening();
  }, [startListening, transcribeRecordedBlob]);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore unmount stop error
        }
      }
      cleanupRecordingResources();
    };
  }, [cleanupRecordingResources]);

  return {
    supported,
    isListening,
    isTranscribing,
    interimTranscript,
    audioLevel,
    durationMs,
    detectedLanguage,
    detectedLanguageLabel,
    permissionState,
    error,
    clearError: () => setError(null),
    startListening,
    stopListening,
    retry,
  };
}
