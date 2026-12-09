import { z } from 'zod';

export const RiskSeveritySchema = z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
export type RiskSeverity = z.infer<typeof RiskSeveritySchema>;

export const ReadinessStatusSchema = z.enum(['READY', 'NEEDS_ATTENTION', 'BLOCKED']);
export type ReadinessStatus = z.infer<typeof ReadinessStatusSchema>;

export const FindingCategorySchema = z.enum([
  'REQUIREMENTS',
  'SECURITY',
  'REGRESSION',
  'TESTING',
  'ARCHITECTURE',
  'INCIDENT_TRIAGE'
]);
export type FindingCategory = z.infer<typeof FindingCategorySchema>;

export interface AcceptanceCriterion {
  id: string;
  text: string;
  checked: boolean;
  keywords: string[];
}

export interface JiraIssueContext {
  key: string;
  summary: string;
  issueType: string;
  status: string;
  priority: string;
  labels: string[];
  descriptionText: string;
  acceptanceCriteria: AcceptanceCriterion[];
  isIncident: boolean;
  linkedIssueKeys: string[];
}

export interface ConfluenceDocContext {
  id: string;
  title: string;
  url: string;
  spaceKey?: string;
  excerpt: string;
  constraints: string[];
  hasRunbook: boolean;
  hasRollbackSection: boolean;
}

export interface DiffFile {
  path: string;
  additions: number;
  deletions: number;
  isTestFile: boolean;
  isMigrationOrSchema: boolean;
  isAuthOrSecuritySensitive: boolean;
  addedLines: Array<{ lineNumber: number; content: string }>;
  removedLines: Array<{ lineNumber: number; content: string }>;
}

export interface PullRequestContext {
  source: 'bitbucket' | 'github' | 'manual_diff';
  title: string;
  url?: string;
  author?: string;
  files: DiffFile[];
  totalAdditions: number;
  totalDeletions: number;
  rawDiffTruncated: boolean;
}

export const DeterministicFindingSchema = z.object({
  id: z.string(),
  ruleId: z.string(),
  category: FindingCategorySchema,
  severity: RiskSeveritySchema,
  title: z.string(),
  description: z.string(),
  filePath: z.string().optional(),
  lineNumber: z.number().int().positive().optional(),
  evidence: z.string().optional(),
  recommendation: z.string()
});
export type DeterministicFinding = z.infer<typeof DeterministicFindingSchema>;

export const ChecklistItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: FindingCategorySchema,
  severity: RiskSeveritySchema,
  sourceRef: z.string().optional(),
  completed: z.boolean()
});
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;

export const AIReviewSummarySchema = z.object({
  mode: z.enum(['llm', 'deterministic-fallback']),
  provider: z.string(),
  executiveSummary: z.string().min(10).max(1200),
  requirementGaps: z.array(z.string()).max(10),
  securityAndRegressionNotes: z.array(z.string()).max(10),
  incidentTriageNotes: z.array(z.string()).max(10),
  recommendedActions: z.array(z.string()).max(10),
  confidence: z.number().min(0).max(1)
});
export type AIReviewSummary = z.infer<typeof AIReviewSummarySchema>;

export interface GuardAnalysisReport {
  issueKey: string;
  analyzedAt: string;
  readinessScore: number;
  status: ReadinessStatus;
  jira: JiraIssueContext;
  confluenceDocs: ConfluenceDocContext[];
  pullRequest: PullRequestContext | null;
  findings: DeterministicFinding[];
  aiSummary: AIReviewSummary;
  checklist: ChecklistItem[];
}
