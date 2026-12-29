import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().unique(),
  description: text('description').notNull().default(''),
  headProfileId: integer('head_profile_id'),
  jurisdictionDistrict: text('jurisdiction_district'),
  slaHours: integer('sla_hours').notNull().default(72),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    role: text('role').notNull().default('citizen'), // citizen | government_officer | department_head | super_admin
    departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
    district: text('district'),
    constituency: text('constituency'),
    jurisdiction: text('jurisdiction'),
    preferredLanguage: text('preferred_language').notNull().default('english'), // telugu | tenglish | english
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('profiles_email_idx').on(table.email),
    index('profiles_role_idx').on(table.role),
    index('profiles_department_idx').on(table.departmentId),
  ]
);

export const grievances = pgTable(
  'grievances',
  {
    id: text('id').primaryKey(), // e.g., AP-2026-1001
    citizenProfileId: integer('citizen_profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
    assignedOfficerId: integer('assigned_officer_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    subcategory: text('subcategory'),
    district: text('district'),
    constituency: text('constituency'),
    ward: text('ward'),
    locality: text('locality'),
    latitude: real('latitude'),
    longitude: real('longitude'),
    priority: text('priority').notNull().default('Normal'), // Critical | High | Normal
    priorityReason: text('priority_reason'),
    status: text('status').notNull().default('Submitted'),
    // Submitted | AI Analysed | Under Review | Assigned to Department | In Progress | Action Taken | Resolved | Additional Information Required | Rejected | Reopened
    rejectionReason: text('rejection_reason'),
    inputMode: text('input_mode').notNull().default('text'), // text | voice
    language: text('language').notNull().default('english'),
    aiSummary: text('ai_summary'),
    slaDueAt: timestamp('sla_due_at'),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('grievances_citizen_idx').on(table.citizenProfileId),
    index('grievances_department_idx').on(table.departmentId),
    index('grievances_officer_idx').on(table.assignedOfficerId),
    index('grievances_status_idx').on(table.status),
    index('grievances_category_idx').on(table.category),
    index('grievances_district_idx').on(table.district),
    index('grievances_created_idx').on(table.createdAt),
  ]
);

export const grievanceDocuments = pgTable(
  'grievance_documents',
  {
    id: serial('id').primaryKey(),
    grievanceId: text('grievance_id').references(() => grievances.id, { onDelete: 'cascade' }),
    uploadedByProfileId: integer('uploaded_by_profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageFileName: text('storage_file_name').notNull(),
    documentType: text('document_type').notNull().default('supporting_evidence'),
    uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
  },
  (table) => [index('grievance_docs_grievance_idx').on(table.grievanceId)]
);

export const documentExtractions = pgTable(
  'document_extractions',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => grievanceDocuments.id, { onDelete: 'cascade' })
      .notNull(),
    detectedDocumentType: text('detected_document_type').notNull().default('Unknown'),
    summary: text('summary').notNull(),
    extractedFields: jsonb('extracted_fields').$type<Record<string, string>>().notNull().default({}),
    extractedFacts: jsonb('extracted_facts').$type<string[]>().notNull().default([]),
    missingFields: jsonb('missing_fields').$type<string[]>().notNull().default([]),
    inconsistencies: jsonb('inconsistencies').$type<string[]>().notNull().default([]),
    confirmedByCitizen: boolean('confirmed_by_citizen').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('doc_extractions_doc_idx').on(table.documentId)]
);

export const aiAnalyses = pgTable(
  'ai_analyses',
  {
    id: serial('id').primaryKey(),
    grievanceId: text('grievance_id')
      .references(() => grievances.id, { onDelete: 'cascade' })
      .notNull(),
    detectedLanguage: text('detected_language').notNull().default('english'),
    problemSummary: text('problem_summary').notNull(),
    recommendedCategory: text('recommended_category').notNull(),
    recommendedSubcategory: text('recommended_subcategory'),
    recommendedDepartmentName: text('recommended_department_name'),
    recommendedPriority: text('recommended_priority').notNull().default('Normal'),
    confidence: text('confidence').notNull().default('medium'),
    confidenceExplanation: text('confidence_explanation').notNull().default(''),
    relevantAuthority: text('relevant_authority').notNull(),
    applicableProcedures: jsonb('applicable_procedures').$type<string[]>().notNull().default([]),
    legalOrPolicyNotes: text('legal_or_policy_notes').notNull().default(''),
    requiredDocuments: jsonb('required_documents').$type<string[]>().notNull().default([]),
    missingQuestions: jsonb('missing_questions')
      .$type<Array<{ question: string; importance: 'required' | 'helpful'; answered?: boolean; answer?: string }>>()
      .notNull()
      .default([]),
    solutionSteps: jsonb('solution_steps')
      .$type<Array<{ title: string; description: string; authority?: string; completed?: boolean }>>()
      .notNull()
      .default([]),
    englishDraft: text('english_draft').notNull().default(''),
    teluguDraft: text('telugu_draft').notNull().default(''),
    officialResponseDraft: text('official_response_draft').notNull().default(''),
    suggestedAdminActions: jsonb('suggested_admin_actions').$type<string[]>().notNull().default([]),
    duplicateGrievanceIds: jsonb('duplicate_grievance_ids').$type<string[]>().notNull().default([]),
    needsProfessionalAdvice: boolean('needs_professional_advice').notNull().default(false),
    professionalAdviceReason: text('professional_advice_reason'),
    groundedSources: jsonb('grounded_sources')
      .$type<Array<{ title: string; url: string }>>()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('ai_analyses_grievance_idx').on(table.grievanceId)]
);

export const assignments = pgTable(
  'assignments',
  {
    id: serial('id').primaryKey(),
    grievanceId: text('grievance_id')
      .references(() => grievances.id, { onDelete: 'cascade' })
      .notNull(),
    departmentId: integer('department_id')
      .references(() => departments.id, { onDelete: 'cascade' })
      .notNull(),
    officerProfileId: integer('officer_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    assignedByProfileId: integer('assigned_by_profile_id')
      .references(() => profiles.id, { onDelete: 'set null' }),
    notes: text('notes'),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [index('assignments_grievance_idx').on(table.grievanceId)]
);

export const caseUpdates = pgTable(
  'case_updates',
  {
    id: serial('id').primaryKey(),
    grievanceId: text('grievance_id')
      .references(() => grievances.id, { onDelete: 'cascade' })
      .notNull(),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    actorRole: text('actor_role').notNull(), // citizen | ai | government_officer | department_head | super_admin | system
    actorName: text('actor_name').notNull(),
    previousStatus: text('previous_status'),
    status: text('status').notNull(),
    officialRemarks: text('official_remarks').notNull(),
    isPublicToCitizen: boolean('is_public_to_citizen').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('case_updates_grievance_idx').on(table.grievanceId)]
);

export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    grievanceId: text('grievance_id').references(() => grievances.id, { onDelete: 'set null' }),
    mode: text('mode').notNull().default('citizen_agent'), // citizen_agent | officer_assistant
    title: text('title').notNull().default('AI Assistant Conversation'),
    language: text('language').notNull().default('english'),
    contextSummary: text('context_summary'),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_conversations_profile_idx').on(table.profileId),
    index('ai_conversations_grievance_idx').on(table.grievanceId),
  ]
);

export const conversationMessages = pgTable(
  'conversation_messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => aiConversations.id, { onDelete: 'cascade' })
      .notNull(),
    sender: text('sender').notNull(), // user | ai | officer
    senderName: text('sender_name').notNull(),
    language: text('language').notNull().default('english'),
    text: text('text').notNull(),
    spokenReply: text('spoken_reply'),
    inputMode: text('input_mode').notNull().default('text'), // text | voice
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('conv_messages_conv_idx').on(table.conversationId)]
);

export const voiceTranscripts = pgTable(
  'voice_transcripts',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => aiConversations.id, { onDelete: 'cascade' })
      .notNull(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    language: text('language').notNull().default('english'),
    direction: text('direction').notNull(), // user | ai
    transcriptText: text('transcript_text').notNull(),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('voice_transcripts_conv_idx').on(table.conversationId)]
);

export const aiTasks = pgTable(
  'ai_tasks',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    grievanceId: text('grievance_id').references(() => grievances.id, { onDelete: 'set null' }),
    conversationId: integer('conversation_id').references(() => aiConversations.id, {
      onDelete: 'set null',
    }),
    taskType: text('task_type').notNull().default('form_assistance'), // form_assistance | grievance_submission | document_package
    title: text('title').notNull(),
    currentStage: text('current_stage').notNull().default('Understanding Request'),
    // Understanding Request | Collecting Information | Preparing Documents | Filling Form | Awaiting Approval | Executing Action | Verifying Result | Completed
    status: text('status').notNull().default('active'), // active | paused | cancelled | completed
    planSummary: text('plan_summary'),
    collectedData: jsonb('collected_data').$type<Record<string, string>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('ai_tasks_profile_idx').on(table.profileId)]
);

export const taskSteps = pgTable(
  'task_steps',
  {
    id: serial('id').primaryKey(),
    taskId: integer('task_id')
      .references(() => aiTasks.id, { onDelete: 'cascade' })
      .notNull(),
    stepOrder: integer('step_order').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    status: text('status').notNull().default('pending'), // pending | in_progress | completed | skipped
    completedAt: timestamp('completed_at'),
  },
  (table) => [index('task_steps_task_idx').on(table.taskId)]
);

export interface FormFieldDef {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select';
  required: boolean;
  placeholder?: string;
  options?: string[];
  helpText?: string;
}

export const formTemplates = pgTable('form_templates', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  departmentName: text('department_name').notNull(),
  description: text('description').notNull(),
  eligibilityNotes: text('eligibility_notes').notNull(),
  requiredDocuments: jsonb('required_documents').$type<string[]>().notNull().default([]),
  officialPortalUrl: text('official_portal_url'),
  apiConnected: boolean('api_connected').notNull().default(false),
  fieldsSchema: jsonb('fields_schema').$type<FormFieldDef[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const formSubmissions = pgTable(
  'form_submissions',
  {
    id: serial('id').primaryKey(),
    templateId: integer('template_id')
      .references(() => formTemplates.id, { onDelete: 'restrict' })
      .notNull(),
    taskId: integer('task_id').references(() => aiTasks.id, { onDelete: 'set null' }),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    grievanceId: text('grievance_id').references(() => grievances.id, { onDelete: 'set null' }),
    filledData: jsonb('filled_data').$type<Record<string, string>>().notNull().default({}),
    validationWarnings: jsonb('validation_warnings').$type<string[]>().notNull().default([]),
    missingFields: jsonb('missing_fields').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('draft'),
    // draft | awaiting_approval | approved_internal | manual_submission_guided | submitted | cancelled
    idempotencyKey: text('idempotency_key').notNull(),
    referenceNumber: text('reference_number'),
    submittedAt: timestamp('submitted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('form_submissions_idempotency_idx').on(table.idempotencyKey),
    index('form_submissions_profile_idx').on(table.profileId),
  ]
);

export const actionApprovals = pgTable(
  'action_approvals',
  {
    id: serial('id').primaryKey(),
    taskId: integer('task_id').references(() => aiTasks.id, { onDelete: 'cascade' }),
    grievanceId: text('grievance_id').references(() => grievances.id, { onDelete: 'cascade' }),
    formSubmissionId: integer('form_submission_id').references(() => formSubmissions.id, {
      onDelete: 'cascade',
    }),
    requestedByProfileId: integer('requested_by_profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    actionType: text('action_type').notNull(), // submit_grievance | prepare_form_package | manual_external_submission | share_documents | legal_declaration
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    destination: text('destination').notNull(),
    destinationUrl: text('destination_url'),
    informationToShare: text('information_to_share').notNull(),
    canAutoExecute: boolean('can_auto_execute').notNull().default(false),
    requiresExtraConfirmation: boolean('requires_extra_confirmation').notNull().default(false),
    manualSteps: jsonb('manual_steps').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('pending_approval'), // pending_approval | approved | rejected | revision_requested | cancelled
    version: integer('version').notNull().default(1),
    citizenNote: text('citizen_note'),
    decidedAt: timestamp('decided_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('action_approvals_profile_idx').on(table.requestedByProfileId),
    index('action_approvals_grievance_idx').on(table.grievanceId),
    index('action_approvals_task_idx').on(table.taskId),
  ]
);

export const actionExecutionLogs = pgTable(
  'action_execution_logs',
  {
    id: serial('id').primaryKey(),
    approvalId: integer('approval_id').references(() => actionApprovals.id, { onDelete: 'set null' }),
    taskId: integer('task_id').references(() => aiTasks.id, { onDelete: 'set null' }),
    grievanceId: text('grievance_id').references(() => grievances.id, { onDelete: 'set null' }),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    actionPerformed: text('action_performed').notNull(),
    executionStatus: text('execution_status').notNull(), // executed_internal | manual_submission_guided | rejected | cancelled | failed
    verified: boolean('verified').notNull().default(false),
    verificationDetails: text('verification_details'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('action_exec_logs_approval_idx').on(table.approvalId)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    recipientProfileId: integer('recipient_profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    grievanceId: text('grievance_id').references(() => grievances.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    type: text('type').notNull().default('info'), // info | status | assignment | approval | alert
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_recipient_idx').on(table.recipientProfileId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    entityType: text('entity_type').notNull(), // grievance | department | profile | approval | form_submission
    entityId: text('entity_id').notNull(),
    action: text('action').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)]
);

export const citizenFeedback = pgTable(
  'citizen_feedback',
  {
    id: serial('id').primaryKey(),
    grievanceId: text('grievance_id')
      .references(() => grievances.id, { onDelete: 'cascade' })
      .notNull(),
    citizenProfileId: integer('citizen_profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    rating: integer('rating').notNull(), // 1-5
    comment: text('comment'),
    resolvedSatisfactorily: boolean('resolved_satisfactorily').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('citizen_feedback_unique_idx').on(table.grievanceId, table.citizenProfileId)]
);

// Relations
export const departmentsRelations = relations(departments, ({ many }) => ({
  profiles: many(profiles),
  grievances: many(grievances),
}));

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  department: one(departments, {
    fields: [profiles.departmentId],
    references: [departments.id],
  }),
  grievances: many(grievances),
  notifications: many(notifications),
}));

export const grievancesRelations = relations(grievances, ({ one, many }) => ({
  citizen: one(profiles, {
    fields: [grievances.citizenProfileId],
    references: [profiles.id],
  }),
  department: one(departments, {
    fields: [grievances.departmentId],
    references: [departments.id],
  }),
  assignedOfficer: one(profiles, {
    fields: [grievances.assignedOfficerId],
    references: [profiles.id],
  }),
  documents: many(grievanceDocuments),
  analyses: many(aiAnalyses),
  updates: many(caseUpdates),
  assignments: many(assignments),
}));
