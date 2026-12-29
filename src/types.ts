export type LanguageMode = 'telugu' | 'tenglish' | 'english';

export type ActiveTab = 'citizen' | 'legal' | 'dashboard';

export type ActivePortal = 'citizen' | 'resolution';

export type PriorityLevel = 'Critical' | 'High' | 'Normal';

export type TicketStatus = 'Pending' | 'In Progress' | 'Resolved';

export type UserRole = 'citizen' | 'admin';

export type CaseCategory =
  | 'Legal First Aid'
  | 'Government Schemes'
  | 'Education'
  | 'Healthcare'
  | 'Agriculture'
  | 'Employment'
  | 'Women and Child Welfare'
  | 'Public Infrastructure'
  | 'Financial Assistance'
  | 'Other Public Services';

export const CASE_CATEGORIES: readonly CaseCategory[] = [
  'Legal First Aid',
  'Government Schemes',
  'Education',
  'Healthcare',
  'Agriculture',
  'Employment',
  'Women and Child Welfare',
  'Public Infrastructure',
  'Financial Assistance',
  'Other Public Services',
] as const;

export type CaseStatus =
  | 'Submitted'
  | 'Analyzing'
  | 'AI Solution Ready'
  | 'Pending Approval'
  | 'In Progress'
  | 'Needs Human Assistance'
  | 'Completed';

export type Department =
  | 'Water Supply'
  | 'Energy'
  | 'Roads and Buildings'
  | 'Sanitation'
  | 'Municipal Administration'
  | 'Home / Police'
  | 'Other Local Authorities';

export interface StatusHistoryEntry {
  status: TicketStatus;
  timestamp: string;
  note: string;
}

export interface CitizenLocation {
  district?: string;
  constituency?: string;
  ward?: string;
  locality?: string;
}

export interface Ticket {
  id: string;
  originalComplaint: string;
  description: string;
  category: string;
  department: Department;
  district?: string;
  constituency?: string;
  ward: string;
  location: string;
  priority: PriorityLevel;
  priorityReason: string;
  createdAt: string;
  status: TicketStatus;
  photoDataUrl?: string;
  photoPath?: string;
  statusHistory: StatusHistoryEntry[];
  isDemo?: boolean;
}

export interface CivicIssue {
  category: string;
  department: Department;
  description: string;
  location: string;
  ward?: string;
  priority: PriorityLevel;
  priority_reason: string;
}

export interface CivicAnalysisResponse {
  intent: string;
  detected_language: LanguageMode;
  display_text: string;
  spoken_reply: string;
  issues: CivicIssue[];
  tickets: Ticket[];
  agent_steps?: string[];
}

export interface LegalAnalysisResponse {
  intent: string;
  detected_language: LanguageMode;
  category: string;
  summary: string;
  urgency: PriorityLevel;
  immediate_safety_concerns: string;
  relevant_authority: string;
  evidence_to_preserve: string[];
  missing_information: string[];
  display_text: string;
  spoken_reply: string;
  action_checklist: [string, string, string];
  english_draft: string;
  telugu_draft: string;
}

export interface BudgetSector {
  id: string;
  name: string;
  departments: Department[];
  allocatedLakhs: number;
  utilizedLakhs: number;
  color: string;
}

export interface CalculatedInsights {
  totalTickets: number;
  unresolvedCount: number;
  criticalUnresolvedCount: number;
  highUnresolvedCount: number;
  resolvedCount: number;
  resolutionRate: number;
  topWard: { name: string; count: number };
  topDepartment: { name: string; count: number };
  topCategory: { name: string; count: number };
  wardBreakdown: Array<{ name: string; count: number }>;
  departmentBreakdown: Array<{ name: string; count: number; unresolved: number }>;
}

export interface AnalyticsInsightsResponse {
  calculated: CalculatedInsights;
  constituency_recommendations: string[];
  budget_correlation_notes: string[];
  executive_summary: string;
}

/* ============================================================
 * Two-Portal Autonomous Case Resolution Types
 * ============================================================ */

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  preferredLanguage: LanguageMode;
  createdAt: string;
}

export interface CaseDocument {
  id: string;
  caseId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedByRole: UserRole;
  extractedSummary?: string;
  extractedFacts: string[];
  extractionStatus: 'pending' | 'completed' | 'failed';
  extractionError?: string;
}

export interface CaseMessage {
  id: string;
  sender: 'citizen' | 'ai' | 'admin';
  senderName: string;
  language: LanguageMode;
  text: string;
  spokenReply?: string;
  inputMode?: 'text' | 'voice';
  createdAt: string;
}

export interface CaseDraft {
  id: string;
  title: string;
  documentType: string;
  englishContent: string;
  teluguContent: string;
  updatedAt: string;
  version: number;
}

export type ApprovalStatus =
  | 'pending_approval'
  | 'approved'
  | 'executed_internal'
  | 'manual_submission_guided'
  | 'rejected'
  | 'revision_requested';

export interface ApprovalHistoryItem {
  status: ApprovalStatus;
  actor: string;
  timestamp: string;
  note: string;
}

export interface CaseApproval {
  id: string;
  title: string;
  actionType: 'prepare_package' | 'manual_portal_submission' | 'human_referral' | 'case_update';
  documentTitle: string;
  destination: string;
  destinationUrl?: string;
  informationToShare: string;
  summary: string;
  canAutoExecute: boolean;
  manualSteps: string[];
  status: ApprovalStatus;
  version: number;
  requestedAt: string;
  decidedAt?: string;
  executionResult?: string;
  verificationNote?: string;
  history: ApprovalHistoryItem[];
}

export interface MissingInfoItem {
  id: string;
  question: string;
  importance: 'required' | 'helpful';
  resolved: boolean;
  answer?: string;
}

export interface SolutionStep {
  id: string;
  title: string;
  description: string;
  authority?: string;
  completed: boolean;
}

export interface GroundedSource {
  title: string;
  url: string;
}

export interface CaseAiAnalysis {
  analyzedAt: string;
  detectedLanguage: LanguageMode;
  problemSummary: string;
  recommendedCategory: CaseCategory;
  relevantAuthority: string;
  applicableProcedures: string[];
  legalOrPolicyNotes: string;
  confidence: 'high' | 'medium' | 'low';
  confidenceExplanation: string;
  needsHumanAssistance: boolean;
  humanAssistanceReason?: string;
  requiredDocuments: string[];
  groundedSources: GroundedSource[];
}

export interface CaseActivityEntry {
  id: string;
  timestamp: string;
  actor: string;
  actorRole: 'citizen' | 'ai' | 'admin' | 'system';
  action: string;
  details?: string;
}

export interface ResolutionCase {
  id: string;
  citizenId: string;
  citizenName: string;
  citizenEmail: string;
  category: CaseCategory;
  title: string;
  description: string;
  language: LanguageMode;
  inputMode: 'text' | 'voice';
  location: CitizenLocation;
  priority: PriorityLevel;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
  aiAnalysis: CaseAiAnalysis | null;
  documents: CaseDocument[];
  messages: CaseMessage[];
  missingInfo: MissingInfoItem[];
  solutionSteps: SolutionStep[];
  drafts: CaseDraft[];
  approvals: CaseApproval[];
  humanAssistanceRequested: boolean;
  humanAssistanceNote?: string;
  adminGuidanceNotes: Array<{
    id: string;
    adminName: string;
    note: string;
    createdAt: string;
  }>;
  activityLog: CaseActivityEntry[];
  completionCriteriaMet?: string;
  isAnalyzing?: boolean;
  lastError?: string | null;
}

export interface AppNotification {
  id: string;
  userId: string; // citizen user id OR 'admin'
  caseId?: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

/* ============================================================
 * Unified Citizen + Government Platform Types (Cloud SQL)
 * ============================================================ */

export type UnifiedRole = 'citizen' | 'government_officer' | 'department_head' | 'super_admin';

export type GrievanceCategory =
  | 'Legal Assistance'
  | 'Healthcare'
  | 'Education'
  | 'Agriculture'
  | 'Public Infrastructure'
  | 'Water and Sanitation'
  | 'Electricity'
  | 'Government Schemes'
  | 'Public Safety'
  | 'Other Public Grievances';

export const GRIEVANCE_CATEGORY_LIST: readonly GrievanceCategory[] = [
  'Legal Assistance',
  'Healthcare',
  'Education',
  'Agriculture',
  'Public Infrastructure',
  'Water and Sanitation',
  'Electricity',
  'Government Schemes',
  'Public Safety',
  'Other Public Grievances',
] as const;

export type GrievanceWorkflowStatus =
  | 'Submitted'
  | 'AI Analysed'
  | 'Under Review'
  | 'Assigned to Department'
  | 'In Progress'
  | 'Action Taken'
  | 'Resolved'
  | 'Additional Information Required'
  | 'Rejected'
  | 'Reopened';

export const GRIEVANCE_STATUS_LIST: readonly GrievanceWorkflowStatus[] = [
  'Submitted',
  'AI Analysed',
  'Under Review',
  'Assigned to Department',
  'In Progress',
  'Action Taken',
  'Resolved',
  'Additional Information Required',
  'Rejected',
  'Reopened',
] as const;

export const TASK_STAGES = [
  'Understanding Request',
  'Collecting Information',
  'Preparing Documents',
  'Filling Form',
  'Awaiting Approval',
  'Executing Action',
  'Verifying Result',
  'Completed',
] as const;

export type EntityId = string | number;

export interface PlatformProfile {
  id: EntityId;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UnifiedRole;
  departmentId: EntityId | null;
  departmentName?: string | null;
  district: string | null;
  constituency: string | null;
  jurisdiction: string | null;
  preferredLanguage: LanguageMode;
  isActive: boolean;
  createdAt: string;
}

export interface GovDepartment {
  id: EntityId;
  name: string;
  code: string;
  description: string;
  headProfileId: EntityId | null;
  jurisdictionDistrict: string | null;
  slaHours: number;
  createdAt: string;
}

export interface GrievanceDocDTO {
  id: EntityId;
  grievanceId: string | null;
  originalName: string;
  storagePath?: string | null;
  signedUrl?: string | null;
  mimeType: string;
  sizeBytes: number;
  documentType: string;
  uploadedAt: string;
  extraction?: {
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

export interface GrievanceAnalysisDTO {
  id: EntityId;
  grievanceId: string;
  detectedLanguage: LanguageMode;
  problemSummary: string;
  recommendedCategory: string;
  recommendedSubcategory: string | null;
  recommendedDepartmentName: string | null;
  recommendedPriority: PriorityLevel;
  confidence: string;
  confidenceExplanation: string;
  relevantAuthority: string;
  applicableProcedures: string[];
  legalOrPolicyNotes: string;
  requiredDocuments: string[];
  missingQuestions: Array<{ question: string; importance: 'required' | 'helpful'; answered?: boolean; answer?: string }>;
  solutionSteps: Array<{ title: string; description: string; authority?: string; completed?: boolean }>;
  englishDraft: string;
  teluguDraft: string;
  officialResponseDraft: string;
  suggestedAdminActions: string[];
  duplicateGrievanceIds: string[];
  needsProfessionalAdvice: boolean;
  professionalAdviceReason: string | null;
  groundedSources: Array<{ title: string; url: string }>;
  createdAt: string;
}

export interface CaseUpdateDTO {
  id: EntityId;
  grievanceId: string;
  actorRole: string;
  actorName: string;
  previousStatus: string | null;
  status: string;
  officialRemarks: string;
  isPublicToCitizen: boolean;
  createdAt: string;
}

export interface GrievanceDTO {
  id: string;
  citizenProfileId: EntityId;
  citizenName?: string;
  citizenEmail?: string;
  citizenPhone?: string | null;
  departmentId: EntityId | null;
  departmentName?: string | null;
  assignedOfficerId: EntityId | null;
  assignedOfficerName?: string | null;
  title: string;
  description: string;
  category: string;
  subcategory: string | null;
  district: string | null;
  constituency: string | null;
  ward: string | null;
  locality: string | null;
  latitude: number | null;
  longitude: number | null;
  priority: PriorityLevel;
  priorityReason: string | null;
  status: GrievanceWorkflowStatus;
  rejectionReason: string | null;
  inputMode: 'text' | 'voice';
  language: LanguageMode;
  aiSummary: string | null;
  slaDueAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isOverdue?: boolean;
  isDemo?: boolean;
  documents?: GrievanceDocDTO[];
  analysis?: GrievanceAnalysisDTO | null;
  updates?: CaseUpdateDTO[];
  feedback?: {
    id: EntityId;
    rating: number;
    comment: string | null;
    resolvedSatisfactorily: boolean;
    createdAt: string;
  } | null;
}

export interface FormFieldSchema {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select';
  required: boolean;
  placeholder?: string;
  options?: string[];
  helpText?: string;
}

export interface FormTemplateDTO {
  id: EntityId;
  code: string;
  title: string;
  category: string;
  departmentName: string;
  description: string;
  eligibilityNotes: string;
  requiredDocuments: string[];
  officialPortalUrl: string | null;
  apiConnected: boolean;
  fieldsSchema: FormFieldSchema[];
}

export interface ActionApprovalDTO {
  id: EntityId;
  taskId: EntityId | null;
  grievanceId: string | null;
  formSubmissionId: EntityId | null;
  actionType: string;
  title: string;
  summary: string;
  destination: string;
  destinationUrl: string | null;
  informationToShare: string;
  canAutoExecute: boolean;
  requiresExtraConfirmation: boolean;
  manualSteps: string[];
  status: 'pending_approval' | 'approved' | 'rejected' | 'revision_requested' | 'cancelled';
  version: number;
  citizenNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  logs?: Array<{
    id: EntityId;
    actionPerformed: string;
    executionStatus: string;
    verified: boolean;
    verificationDetails: string | null;
    createdAt: string;
  }>;
}

export interface AgentTaskDTO {
  id: EntityId;
  conversationId: EntityId | null;
  grievanceId: string | null;
  taskType: string;
  title: string;
  currentStage: string;
  status: 'active' | 'paused' | 'cancelled' | 'completed';
  planSummary: string | null;
  collectedData: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  steps: Array<{
    id: EntityId;
    stepOrder: number;
    title: string;
    description: string;
    status: string;
    completedAt: string | null;
  }>;
  formSubmission?: {
    id: EntityId;
    templateId: EntityId;
    templateCode: string;
    templateTitle: string;
    apiConnected: boolean;
    officialPortalUrl: string | null;
    fieldsSchema: FormFieldSchema[];
    filledData: Record<string, string>;
    validationWarnings: string[];
    missingFields: string[];
    status: string;
    referenceNumber: string | null;
  } | null;
  approvals: ActionApprovalDTO[];
}

export interface GovNotificationDTO {
  id: EntityId;
  grievanceId: string | null;
  title: string;
  message: string;
  type: string;
  read: boolean;
  createdAt: string;
}

export interface AuditLogDTO {
  id: EntityId;
  actorName: string;
  actorRole: string;
  entityType: string;
  entityId: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface GovAnalyticsDTO {
  totals: {
    total: number;
    newSubmitted: number;
    pending: number;
    inProgress: number;
    resolved: number;
    overdue: number;
    rejected: number;
    resolutionRate: number;
    avgResolutionHours: number;
    avgFeedbackRating: number;
    feedbackCount: number;
  };
  departmentStats: Array<{
    departmentId: EntityId;
    departmentName: string;
    code: string;
    total: number;
    pending: number;
    inProgress: number;
    resolved: number;
    overdue: number;
    resolutionRate: number;
  }>;
  categoryBreakdown: Array<{ name: string; count: number }>;
  officerWorkload: Array<{
    officerId: EntityId;
    officerName: string;
    departmentName: string;
    assigned: number;
    resolved: number;
    active: number;
  }>;
  trendData: Array<{ date: string; submitted: number; resolved: number }>;
  recentSubmissions: GrievanceDTO[];
  urgentCases: GrievanceDTO[];
}

export interface GovernanceIntelligenceDTO {
  executive_overview: string;
  consolidated_clusters: Array<{
    cluster_title: string;
    category: string;
    area_label: string;
    severity: 'Critical' | 'High' | 'Moderate';
    grievance_ids: string[];
    root_cause_hypothesis: string;
    recommended_department: string;
    recommended_inspection: string;
    preventive_actions: string[];
  }>;
  systemic_recommendations: string[];
  mapPoints: Array<{
    id: string;
    title: string;
    category: string;
    district: string;
    ward: string | null;
    locality: string | null;
    priority: string;
    status: string;
    latitude: number;
    longitude: number;
  }>;
}

