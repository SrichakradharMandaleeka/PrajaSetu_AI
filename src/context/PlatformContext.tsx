import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { apiFetch } from '../utils/api';
import {
  claimInitialSuperAdmin as claimInitialSuperAdminSb,
  ensureMyProfile,
  isMissingSchemaError,
  listDepartments,
  listFormTemplates,
  listGrievances,
  listNotifications,
  markNotificationsRead as markNotificationsReadSb,
  subscribeToGovernanceRealtime,
} from '../lib/supabaseGovernance';
import {
  GUEST_DEMO_DEPARTMENTS,
  GUEST_DEMO_GRIEVANCES,
  GUEST_DEMO_NOTIFICATIONS,
  GUEST_DEMO_OFFICERS,
  type GuestDemoOfficer,
} from '../data/guestDemoData';
import type {
  AgentTaskDTO,
  EntityId,
  FormTemplateDTO,
  GovDepartment,
  GovNotificationDTO,
  GrievanceDTO,
  GrievanceWorkflowStatus,
  PlatformProfile,
} from '../types';

export type UnifiedPortal = 'citizen' | 'government';

interface PlatformContextValue {
  supabaseUser: { id: string; email: string } | null;
  profile: PlatformProfile | null;
  isGuestMode: boolean;
  authLoading: boolean;
  authError: string | null;
  schemaSetupRequired: boolean;
  superAdminClaimAvailable: boolean;
  activePortal: UnifiedPortal;
  setActivePortal: (portal: UnifiedPortal) => void;
  authMode: 'signin' | 'signup';
  setAuthMode: (mode: 'signin' | 'signup') => void;
  grievances: GrievanceDTO[];
  departments: GovDepartment[];
  notifications: GovNotificationDTO[];
  templates: FormTemplateDTO[];
  tasks: AgentTaskDTO[];
  selectedGrievanceId: string | null;
  setSelectedGrievanceId: (id: string | null) => void;
  enterGuestMode: (portal?: UnifiedPortal) => void;
  exitGuestToAuth: (portal?: UnifiedPortal, mode?: 'signin' | 'signup') => void;
  signOutUser: () => Promise<void>;
  claimInitialSuperAdmin: () => Promise<void>;
  retrySchemaCheck: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshGrievances: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  refreshTasks: () => Promise<void>;
  refreshDepartments: () => Promise<void>;
  markNotificationsRead: (id?: EntityId) => Promise<void>;
  isStaff: boolean;
  isDeptHeadOrAdmin: boolean;
  isSuperAdmin: boolean;
  // Strictly in-memory Guest Demo Portal sandbox (never persisted to real DBs)
  guestGrievances: GrievanceDTO[];
  guestDepartments: GovDepartment[];
  guestOfficers: GuestDemoOfficer[];
  addGuestGrievanceDemo: (grievance: GrievanceDTO) => void;
  assignGuestGrievanceDemo: (params: {
    grievanceId: string;
    departmentId: EntityId;
    officerId: EntityId | null;
    notes?: string;
  }) => void;
  updateGuestGrievanceStatusDemo: (params: {
    grievanceId: string;
    status: GrievanceWorkflowStatus;
    remarks: string;
    rejectionReason?: string;
  }) => void;
  resetGuestDemoData: () => void;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

export const PlatformProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [supabaseUser, setSupabaseUser] = useState<{ id: string; email: string } | null>(null);
  const [profile, setProfile] = useState<PlatformProfile | null>(null);
  const [isGuestMode, setIsGuestMode] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('prajasetu_guest_mode') === '1';
    } catch {
      return false;
    }
  });
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [schemaSetupRequired, setSchemaSetupRequired] = useState(false);
  const [superAdminClaimAvailable, setSuperAdminClaimAvailable] = useState(false);
  const [activePortal, setActivePortal] = useState<UnifiedPortal>(() => {
    try {
      const saved = sessionStorage.getItem('prajasetu_preferred_portal');
      return saved === 'government' ? 'government' : 'citizen';
    } catch {
      return 'citizen';
    }
  });

  const [authMode, setAuthMode] = useState<'signin' | 'signup'>(() => {
    try {
      return sessionStorage.getItem('prajasetu_auth_mode') === 'signup' ? 'signup' : 'signin';
    } catch {
      return 'signin';
    }
  });

  const [grievances, setGrievances] = useState<GrievanceDTO[]>([]);
  const [departments, setDepartments] = useState<GovDepartment[]>([]);
  const [notifications, setNotifications] = useState<GovNotificationDTO[]>([]);
  const [templates, setTemplates] = useState<FormTemplateDTO[]>([]);
  const [tasks, setTasks] = useState<AgentTaskDTO[]>([]);
  const [selectedGrievanceId, setSelectedGrievanceId] = useState<string | null>(null);

  // Isolated in-memory Guest Demo state (zero real DB/API access)
  const [guestGrievances, setGuestGrievances] = useState<GrievanceDTO[]>(() => GUEST_DEMO_GRIEVANCES);
  const [guestNotifications, setGuestNotifications] = useState<GovNotificationDTO[]>(
    () => GUEST_DEMO_NOTIFICATIONS
  );

  const profileRef = useRef<PlatformProfile | null>(null);
  profileRef.current = profile;

  const isStaff = Boolean(
    profile && ['government_officer', 'department_head', 'super_admin'].includes(profile.role)
  );
  const isDeptHeadOrAdmin = Boolean(
    profile && ['department_head', 'super_admin'].includes(profile.role)
  );
  const isSuperAdmin = profile?.role === 'super_admin';

  const refreshProfile = useCallback(async () => {
    if (!supabaseUser) return;
    try {
      const res = await ensureMyProfile();
      setProfile(res.profile);
      setSuperAdminClaimAvailable(res.superAdminClaimAvailable);
      setSchemaSetupRequired(false);
      setAuthError(null);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        setSchemaSetupRequired(true);
        setAuthError(null);
      } else {
        setAuthError(err instanceof Error ? err.message : 'Could not load your account.');
      }
    }
  }, [supabaseUser]);

  const refreshGrievances = useCallback(async () => {
    const activeProf = profileRef.current;
    if (!activeProf) return;
    try {
      const rows = await listGrievances(activeProf);
      setGrievances(rows);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        setSchemaSetupRequired(true);
      }
    }
  }, []);

  const refreshDepartments = useCallback(async () => {
    if (!profileRef.current) return;
    try {
      const rows = await listDepartments();
      setDepartments(rows);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        setSchemaSetupRequired(true);
      }
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    const activeProf = profileRef.current;
    if (!activeProf) return;
    try {
      const rows = await listNotifications(String(activeProf.id));
      setNotifications(rows);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        setSchemaSetupRequired(true);
      }
    }
  }, []);

  const refreshTemplates = useCallback(async () => {
    if (!profileRef.current) return;
    try {
      const rows = await listFormTemplates();
      setTemplates(rows);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        setSchemaSetupRequired(true);
      }
    }
  }, []);

  const refreshTasks = useCallback(async () => {
    if (!profileRef.current) return;
    try {
      const res = await apiFetch<{ tasks: AgentTaskDTO[] }>('/api/agent/tasks');
      setTasks(res.tasks);
    } catch {
      // Non-fatal if task hydration fails
    }
  }, []);

  const hydrateAuthenticatedWorkspace = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const { profile: loadedProfile, superAdminClaimAvailable: claimAvail } =
        await ensureMyProfile();
      profileRef.current = loadedProfile;
      setProfile(loadedProfile);
      setSuperAdminClaimAvailable(claimAvail);
      setSchemaSetupRequired(false);

      const [gList, dList, nList, tplList, taskRes] = await Promise.all([
        listGrievances(loadedProfile).catch(() => []),
        listDepartments().catch(() => []),
        listNotifications(String(loadedProfile.id)).catch(() => []),
        listFormTemplates().catch(() => []),
        apiFetch<{ tasks: AgentTaskDTO[] }>('/api/agent/tasks').catch(() => ({ tasks: [] })),
      ]);

      setGrievances(gList);
      setDepartments(dList);
      setNotifications(nList);
      setTemplates(tplList);
      setTasks(taskRes.tasks);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        setSchemaSetupRequired(true);
        setProfile(null);
        setAuthError(null);
      } else {
        setAuthError(err instanceof Error ? err.message : 'Could not load your account.');
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const retrySchemaCheck = useCallback(async () => {
    if (!supabaseUser) return;
    await hydrateAuthenticatedWorkspace();
  }, [hydrateAuthenticatedWorkspace, supabaseUser]);

  const markNotificationsRead = useCallback(
    async (id?: EntityId) => {
      if (isGuestMode && !profile && !supabaseUser) {
        setGuestNotifications((prev) =>
          prev.map((n) => (!id || String(n.id) === String(id) ? { ...n, read: true } : n))
        );
        return;
      }
      if (!profile) return;
      await markNotificationsReadSb(String(profile.id), id);
      await refreshNotifications();
    },
    [isGuestMode, profile, refreshNotifications, supabaseUser]
  );

  const enterGuestMode = useCallback((portal: UnifiedPortal = 'citizen') => {
    try {
      sessionStorage.setItem('prajasetu_guest_mode', '1');
      sessionStorage.setItem('prajasetu_preferred_portal', portal);
    } catch {
      // Ignore restricted storage errors
    }
    setIsGuestMode(true);
    setActivePortal(portal);
    setSelectedGrievanceId(null);
    if (window.location.pathname === '/login') {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const exitGuestToAuth = useCallback(
    (portal: UnifiedPortal = 'citizen', mode: 'signin' | 'signup' = 'signin') => {
      try {
        sessionStorage.removeItem('prajasetu_guest_mode');
        sessionStorage.setItem('prajasetu_preferred_portal', portal);
        sessionStorage.setItem('prajasetu_auth_mode', mode);
      } catch {
        // Ignore restricted storage errors
      }
      setIsGuestMode(false);
      setActivePortal(portal);
      setAuthMode(mode);
      setSelectedGrievanceId(null);
    },
    []
  );

  const addGuestGrievanceDemo = useCallback((grievance: GrievanceDTO) => {
    setGuestGrievances((prev) => [{ ...grievance, isDemo: true }, ...prev]);
    setGuestNotifications((prev) => [
      {
        id: Date.now(),
        grievanceId: grievance.id,
        title: `Sample Submission Created (${grievance.id})`,
        message: `Guest Demo record "${grievance.title}" added locally for preview. Real government records are unaffected.`,
        type: 'demo_submission',
        read: false,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  }, []);

  const assignGuestGrievanceDemo = useCallback(
    ({
      grievanceId,
      departmentId,
      officerId,
      notes,
    }: {
      grievanceId: string;
      departmentId: EntityId;
      officerId: EntityId | null;
      notes?: string;
    }) => {
      const dept = GUEST_DEMO_DEPARTMENTS.find((d) => String(d.id) === String(departmentId));
      const officer =
        officerId !== null
          ? GUEST_DEMO_OFFICERS.find((o) => String(o.id) === String(officerId))
          : null;
      const nowIso = new Date().toISOString();

      setGuestGrievances((prev) =>
        prev.map((g) => {
          if (g.id !== grievanceId) return g;
          const nextStatus: GrievanceWorkflowStatus =
            g.status === 'Submitted' || g.status === 'AI Analysed' || g.status === 'Under Review'
              ? 'Assigned to Department'
              : g.status;
          const remark =
            notes?.trim() ||
            `Demo assignment to ${dept?.name || 'Department'}${officer ? ` (${officer.fullName})` : ''}.`;
          return {
            ...g,
            departmentId,
            departmentName: dept?.name || g.departmentName,
            assignedOfficerId: officer?.id ?? null,
            assignedOfficerName: officer?.fullName ?? null,
            status: nextStatus,
            updatedAt: nowIso,
            updates: [
              ...(g.updates ?? []),
              {
                id: Date.now(),
                grievanceId,
                actorRole: 'department_head',
                actorName: 'Guest Admin Simulation',
                previousStatus: g.status,
                status: nextStatus,
                officialRemarks: remark,
                isPublicToCitizen: true,
                createdAt: nowIso,
              },
            ],
          };
        })
      );

      setGuestNotifications((prev) => [
        {
          id: Date.now() + 1,
          grievanceId,
          title: `Sample Case Assigned (${grievanceId})`,
          message: `Demo simulation: routed to ${dept?.code || 'Dept'}${officer ? ` · ${officer.fullName}` : ''}.`,
          type: 'demo_assignment',
          read: false,
          createdAt: nowIso,
        },
        ...prev,
      ]);
    },
    []
  );

  const updateGuestGrievanceStatusDemo = useCallback(
    ({
      grievanceId,
      status,
      remarks,
      rejectionReason,
    }: {
      grievanceId: string;
      status: GrievanceWorkflowStatus;
      remarks: string;
      rejectionReason?: string;
    }) => {
      const nowIso = new Date().toISOString();
      setGuestGrievances((prev) =>
        prev.map((g) => {
          if (g.id !== grievanceId) return g;
          return {
            ...g,
            status,
            rejectionReason:
              status === 'Rejected' ? rejectionReason?.trim() || 'Sample rejection reason' : null,
            resolvedAt: status === 'Resolved' ? nowIso : g.resolvedAt,
            updatedAt: nowIso,
            updates: [
              ...(g.updates ?? []),
              {
                id: Date.now(),
                grievanceId,
                actorRole: 'government_officer',
                actorName: g.assignedOfficerName || 'Demo Officer Simulation',
                previousStatus: g.status,
                status,
                officialRemarks: remarks.trim() || `Demo simulation: status changed to ${status}.`,
                isPublicToCitizen: true,
                createdAt: nowIso,
              },
            ],
          };
        })
      );

      setGuestNotifications((prev) => [
        {
          id: Date.now() + 2,
          grievanceId,
          title: `Sample Status Update (${grievanceId})`,
          message: `Demo simulation: status updated to ${status}.`,
          type: 'demo_status',
          read: false,
          createdAt: nowIso,
        },
        ...prev,
      ]);
    },
    []
  );

  const resetGuestDemoData = useCallback(() => {
    setGuestGrievances(GUEST_DEMO_GRIEVANCES);
    setGuestNotifications(GUEST_DEMO_NOTIFICATIONS);
    setSelectedGrievanceId(null);
  }, []);

  const signOutUser = useCallback(async () => {
    try {
      sessionStorage.removeItem('prajasetu_guest_mode');
    } catch {
      // Ignore restricted storage errors
    }
    setIsGuestMode(false);
    await supabase.auth.signOut().catch(() => undefined);
    setSupabaseUser(null);
    setProfile(null);
    setSchemaSetupRequired(false);
    setGrievances([]);
    setDepartments([]);
    setNotifications([]);
    setTemplates([]);
    setTasks([]);
    setSelectedGrievanceId(null);
    setActivePortal('citizen');
    if (window.location.pathname !== '/login') {
      window.location.replace('/login');
    }
  }, []);

  const claimInitialSuperAdmin = useCallback(async () => {
    const promoted = await claimInitialSuperAdminSb();
    profileRef.current = promoted;
    setProfile(promoted);
    setSuperAdminClaimAvailable(false);
    setActivePortal('government');
    await Promise.all([
      refreshGrievances(),
      refreshDepartments(),
      refreshNotifications(),
      refreshTemplates(),
      refreshTasks(),
    ]);
  }, [
    refreshDepartments,
    refreshGrievances,
    refreshNotifications,
    refreshTasks,
    refreshTemplates,
  ]);

  // Primary Supabase Auth Session listener
  useEffect(() => {
    let active = true;
    let lastLoadedUserId: string | null = null;

    const handleSession = async (user: { id: string; email?: string } | null | undefined) => {
      if (!active) return;

      if (!user) {
        lastLoadedUserId = null;
        setSupabaseUser(null);
        setProfile(null);
        setSchemaSetupRequired(false);
        setSuperAdminClaimAvailable(false);
        setGrievances([]);
        setDepartments([]);
        setNotifications([]);
        setTemplates([]);
        setTasks([]);
        setAuthLoading(false);
        return;
      }

      try {
        sessionStorage.removeItem('prajasetu_guest_mode');
      } catch {
        // Ignore storage errors
      }
      setIsGuestMode(false);
      setSupabaseUser({ id: user.id, email: user.email ?? '' });

      if (lastLoadedUserId === user.id && profileRef.current) {
        setAuthLoading(false);
        return;
      }
      lastLoadedUserId = user.id;
      await hydrateAuthenticatedWorkspace();
    };

    supabase.auth
      .getSession()
      .then(({ data }) => void handleSession(data.session?.user))
      .catch(() => void handleSession(null));

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void handleSession(session?.user);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [hydrateAuthenticatedWorkspace]);

  // Real-time Supabase postgres_changes listener (never runs in Guest Demo Mode)
  useEffect(() => {
    if (!supabaseUser || !profile || schemaSetupRequired) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleGrievanceRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void refreshGrievances();
      }, 180);
    };

    const unsubscribe = subscribeToGovernanceRealtime({
      userId: String(profile.id),
      onGrievanceChange: () => {
        scheduleGrievanceRefresh();
      },
      onNotificationChange: () => {
        void refreshNotifications();
      },
      onDepartmentChange: () => {
        void refreshDepartments();
      },
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [
    profile,
    refreshDepartments,
    refreshGrievances,
    refreshNotifications,
    schemaSetupRequired,
    supabaseUser,
  ]);

  const activeNotifications =
    isGuestMode && !profile && !supabaseUser ? guestNotifications : notifications;

  return (
    <PlatformContext.Provider
      value={{
        supabaseUser,
        profile,
        isGuestMode,
        authLoading,
        authError,
        schemaSetupRequired,
        superAdminClaimAvailable,
        activePortal,
        setActivePortal,
        authMode,
        setAuthMode,
        grievances,
        departments,
        notifications: activeNotifications,
        templates,
        tasks,
        selectedGrievanceId,
        setSelectedGrievanceId,
        enterGuestMode,
        exitGuestToAuth,
        signOutUser,
        claimInitialSuperAdmin,
        retrySchemaCheck,
        refreshProfile,
        refreshGrievances,
        refreshNotifications,
        refreshTasks,
        refreshDepartments,
        markNotificationsRead,
        isStaff,
        isDeptHeadOrAdmin,
        isSuperAdmin,
        guestGrievances,
        guestDepartments: GUEST_DEMO_DEPARTMENTS,
        guestOfficers: GUEST_DEMO_OFFICERS,
        addGuestGrievanceDemo,
        assignGuestGrievanceDemo,
        updateGuestGrievanceStatusDemo,
        resetGuestDemoData,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
};

export function usePlatform(): PlatformContextValue {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform must be used within PlatformProvider');
  return ctx;
}
