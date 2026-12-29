import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_DEMO_TICKETS } from '../data/demoData';
import {
  createTickets,
  deleteAllUserTickets,
  deleteTicket as deleteTicketInSupabase,
  getUserTicketsCount,
  loadUserLanguage,
  loadUserTickets,
  saveUserLanguage,
  updateTicket as updateTicketInSupabase,
} from '../lib/supabaseData';
import { deleteFileFromStorage } from '../lib/supabaseStorage';
import { supabase } from '../supabaseClient.js';
import {
  ActiveTab,
  AnalyticsInsightsResponse,
  CivicAnalysisResponse,
  LanguageMode,
  LegalAnalysisResponse,
  Ticket,
  TicketStatus,
} from '../types';

const STORAGE_KEY_TICKETS = 'prajasetu_tickets_v2';
const STORAGE_KEY_LANGUAGE = 'prajasetu_language_v1';

interface AppContextValue {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  language: LanguageMode;
  setLanguage: (lang: LanguageMode) => void;
  tickets: Ticket[];
  addTickets: (newTickets: Ticket[]) => void;
  updateTicketStatus: (ticketId: string, status: TicketStatus, note: string) => void;
  deleteTicket: (ticketId: string) => void;
  resetDemoData: () => void;
  selectedTicketId: string | null;
  setSelectedTicketId: (id: string | null) => void;
  openTicketInDashboard: (ticketId: string) => void;
  civicResult: CivicAnalysisResponse | null;
  setCivicResult: (result: CivicAnalysisResponse | null) => void;
  legalResult: LegalAnalysisResponse | null;
  setLegalResult: (result: LegalAnalysisResponse | null) => void;
  analyticsInsights: AnalyticsInsightsResponse | null;
  setAnalyticsInsights: (insights: AnalyticsInsightsResponse | null) => void;
  aiReady: boolean | null;
  metrics: {
    total: number;
    criticalOrHigh: number;
    inProgress: number;
    resolved: number;
    pending: number;
  };
}

const AppContext = createContext<AppContextValue | null>(null);

function loadStoredTickets(): Ticket[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TICKETS);
    if (!raw) return INITIAL_DEMO_TICKETS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0]?.id === 'string') {
      return parsed as Ticket[];
    }
    return INITIAL_DEMO_TICKETS;
  } catch {
    return INITIAL_DEMO_TICKETS;
  }
}

function loadStoredLanguage(): LanguageMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LANGUAGE);
    if (raw === 'telugu' || raw === 'tenglish' || raw === 'english') {
      return raw;
    }
    return 'tenglish';
  } catch {
    return 'tenglish';
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('citizen');
  const [language, setLanguageState] = useState<LanguageMode>(loadStoredLanguage);
  const [tickets, setTickets] = useState<Ticket[]>(loadStoredTickets);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [civicResult, setCivicResult] = useState<CivicAnalysisResponse | null>(null);
  const [legalResult, setLegalResult] = useState<LegalAnalysisResponse | null>(null);
  const [analyticsInsights, setAnalyticsInsights] = useState<AnalyticsInsightsResponse | null>(null);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [hasSupabaseSession, setHasSupabaseSession] = useState(false);
  const [supabaseTicketsReady, setSupabaseTicketsReady] = useState(false);
  const [supabasePrefsReady, setSupabasePrefsReady] = useState(false);
  const [remoteTicketCount, setRemoteTicketCount] = useState<number | null>(null);
  const ticketsRef = useRef<Ticket[]>(tickets);

  useEffect(() => {
    ticketsRef.current = tickets;
  }, [tickets]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Health check failed'))))
      .then((data: { aiReady?: boolean }) => {
        if (active) setAiReady(Boolean(data.aiReady));
      })
      .catch(() => {
        if (active) setAiReady(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load user's tickets & preferences from Supabase when authenticated
  useEffect(() => {
    let active = true;

    const syncFromSupabase = async () => {
      try {
        const [remoteTickets, remoteCount, remoteLang] = await Promise.all([
          loadUserTickets(),
          getUserTicketsCount(),
          loadUserLanguage(),
        ]);
        if (!active) return;
        if (remoteTickets !== null) {
          setSupabaseTicketsReady(true);
          setTickets(remoteTickets);
          setRemoteTicketCount(remoteCount ?? remoteTickets.length);
        } else {
          setSupabaseTicketsReady(false);
          setRemoteTicketCount(null);
        }
        if (remoteLang) {
          setSupabasePrefsReady(true);
          setLanguageState(remoteLang);
        } else if (remoteTickets !== null) {
          setSupabasePrefsReady(true);
        } else {
          setSupabasePrefsReady(false);
        }
      } catch (err) {
        if (!active) return;
        setSupabaseTicketsReady(false);
        setSupabasePrefsReady(false);
        setRemoteTicketCount(null);
        console.warn('Supabase sync unavailable, using local data:', err);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const loggedIn = Boolean(data.session);
      setHasSupabaseSession(loggedIn);
      if (loggedIn) {
        void syncFromSupabase();
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const loggedIn = Boolean(session);
      setHasSupabaseSession(loggedIn);
      if (loggedIn) {
        void syncFromSupabase();
      } else {
        setSupabaseTicketsReady(false);
        setSupabasePrefsReady(false);
        setRemoteTicketCount(null);
        setTickets(loadStoredTickets());
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Refresh real database count automatically when tickets are created/deleted externally
  useEffect(() => {
    if (!hasSupabaseSession || !supabaseTicketsReady) return;
    let active = true;

    const refreshCount = () => {
      void getUserTicketsCount()
        .then((count) => {
          if (active && count !== null) setRemoteTicketCount(count);
        })
        .catch(() => {});
    };

    const channel = supabase
      .channel('public-tickets-count')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tickets' },
        () => refreshCount()
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [hasSupabaseSession, supabaseTicketsReady]);

  // Keep localStorage cache when signed out or before Supabase tables are created
  useEffect(() => {
    if (hasSupabaseSession && supabaseTicketsReady) return;
    try {
      localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(tickets));
    } catch {
      try {
        const stripped = tickets.map(({ photoDataUrl: _omit, ...rest }) => rest);
        localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(stripped));
      } catch {
        // Ignore storage errors in restricted browsing contexts
      }
    }
  }, [tickets, hasSupabaseSession, supabaseTicketsReady]);

  const setLanguage = useCallback(
    (lang: LanguageMode) => {
      setLanguageState(lang);
      try {
        localStorage.setItem(STORAGE_KEY_LANGUAGE, lang);
      } catch {
        // Ignore storage errors
      }
      if (hasSupabaseSession && supabasePrefsReady) {
        void saveUserLanguage(lang).catch((err) => {
          console.warn('Supabase save language failed:', err);
        });
      }
    },
    [hasSupabaseSession, supabasePrefsReady]
  );

  const addTickets = useCallback(
    (newTickets: Ticket[]) => {
      setTickets((prev) => {
        const existing = new Set(prev.map((t) => t.id));
        const unique = newTickets.filter((t) => !existing.has(t.id));
        return [...unique, ...prev];
      });
      setAnalyticsInsights(null);

      if (hasSupabaseSession && supabaseTicketsReady) {
        void createTickets(newTickets)
          .then(() => getUserTicketsCount())
          .then((count) => {
            if (count !== null) setRemoteTicketCount(count);
          })
          .catch((err) => {
            console.warn('Supabase create tickets failed:', err);
          });
      }
    },
    [hasSupabaseSession, supabaseTicketsReady]
  );

  const updateTicketStatus = useCallback(
    (ticketId: string, status: TicketStatus, note: string) => {
      const nowIso = new Date().toISOString();
      const cleanNote = note.trim() || `Status updated to ${status} by representative office.`;
      const existingTicket = ticketsRef.current.find((t) => t.id === ticketId);
      const updatedHistory: Ticket['statusHistory'] | null = existingTicket
        ? [
            ...existingTicket.statusHistory,
            {
              status,
              timestamp: nowIso,
              note: cleanNote,
            },
          ]
        : null;

      setTickets((prev) =>
        prev.map((ticket) => {
          if (ticket.id !== ticketId) return ticket;
          const nextHistory = [
            ...ticket.statusHistory,
            {
              status,
              timestamp: nowIso,
              note: cleanNote,
            },
          ];
          return {
            ...ticket,
            status,
            statusHistory: nextHistory,
          };
        })
      );
      setAnalyticsInsights(null);

      if (hasSupabaseSession && supabaseTicketsReady && updatedHistory) {
        void updateTicketInSupabase(ticketId, {
          status,
          statusHistory: updatedHistory,
        }).catch((err) => {
          console.warn('Supabase update ticket failed:', err);
        });
      }
    },
    [hasSupabaseSession, supabaseTicketsReady]
  );

  const deleteTicket = useCallback(
    (ticketId: string) => {
      const target = ticketsRef.current.find((t) => t.id === ticketId);
      setTickets((prev) => prev.filter((t) => t.id !== ticketId));
      setSelectedTicketId((prev) => (prev === ticketId ? null : prev));
      setAnalyticsInsights(null);

      if (target?.photoPath && hasSupabaseSession) {
        void deleteFileFromStorage({ path: target.photoPath }).catch((err) => {
          console.warn('Supabase storage delete failed:', err);
        });
      }

      if (hasSupabaseSession && supabaseTicketsReady) {
        void deleteTicketInSupabase(ticketId)
          .then(() => getUserTicketsCount())
          .then((count) => {
            if (count !== null) setRemoteTicketCount(count);
          })
          .catch((err) => {
            console.warn('Supabase delete ticket failed:', err);
          });
      }
    },
    [hasSupabaseSession, supabaseTicketsReady]
  );

  const resetDemoData = useCallback(() => {
    const useRemote = hasSupabaseSession && supabaseTicketsReady;
    const photosToRemove = ticketsRef.current
      .map((t) => t.photoPath)
      .filter((p): p is string => Boolean(p));

    setTickets(useRemote ? [] : INITIAL_DEMO_TICKETS);
    if (useRemote) {
      setRemoteTicketCount(0);
    }
    setSelectedTicketId(null);
    setCivicResult(null);
    setAnalyticsInsights(null);

    if (useRemote) {
      for (const path of photosToRemove) {
        void deleteFileFromStorage({ path }).catch((err) => {
          console.warn('Supabase storage delete failed:', err);
        });
      }
      void deleteAllUserTickets()
        .then(() => getUserTicketsCount())
        .then((count) => {
          if (count !== null) setRemoteTicketCount(count);
        })
        .catch((err) => {
          console.warn('Supabase delete all tickets failed:', err);
        });
    } else {
      try {
        localStorage.removeItem(STORAGE_KEY_TICKETS);
      } catch {
        // Ignore storage errors
      }
    }
  }, [hasSupabaseSession, supabaseTicketsReady]);

  const openTicketInDashboard = useCallback((ticketId: string) => {
    setSelectedTicketId(ticketId);
    setActiveTab('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const metrics = useMemo(() => {
    const total =
      hasSupabaseSession && supabaseTicketsReady && remoteTicketCount !== null
        ? remoteTicketCount
        : tickets.length;
    const criticalOrHigh = tickets.filter((t) => t.priority === 'Critical' || t.priority === 'High').length;
    const inProgress = tickets.filter((t) => t.status === 'In Progress').length;
    const resolved = tickets.filter((t) => t.status === 'Resolved').length;
    const pending = tickets.filter((t) => t.status === 'Pending').length;
    return { total, criticalOrHigh, inProgress, resolved, pending };
  }, [tickets, hasSupabaseSession, supabaseTicketsReady, remoteTicketCount]);

  const value: AppContextValue = {
    activeTab,
    setActiveTab,
    language,
    setLanguage,
    tickets,
    addTickets,
    updateTicketStatus,
    deleteTicket,
    resetDemoData,
    selectedTicketId,
    setSelectedTicketId,
    openTicketInDashboard,
    civicResult,
    setCivicResult,
    legalResult,
    setLegalResult,
    analyticsInsights,
    setAnalyticsInsights,
    aiReady,
    metrics,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
