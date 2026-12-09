import Resolver from '@forge/resolver';
import { getStoredReport, toggleChecklistItem } from './services/checklistService.js';
import { fetchBitbucketPullRequest } from './services/diffService.js';
import { analyzeIssueContext } from './services/guardService.js';
import { fetchConfluenceContext } from './services/confluenceService.js';
import { fetchJiraIssueContext } from './services/jiraService.js';
import { runDeterministicChecks } from './services/ruleEngine.js';
import {
  AnalyzeContextInputSchema,
  JiraIssueKeySchema,
  RovoAnalyzeInputSchema,
  ToggleChecklistInputSchema,
  extractJiraKeysFromText
} from './validators/input.js';

const resolver = new Resolver();

resolver.define('getReport', async (req) => {
  const issueKey = JiraIssueKeySchema.parse(req.payload?.issueKey);
  const stored = await getStoredReport(issueKey);
  if (stored) {
    return { report: stored };
  }
  const fresh = await analyzeIssueContext({ issueKey, forceRefresh: true });
  return { report: fresh };
});

resolver.define('analyzeContext', async (req) => {
  const parsed = AnalyzeContextInputSchema.safeParse(req.payload);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join('; '));
  }
  const report = await analyzeIssueContext(parsed.data);
  return { report };
});

resolver.define('toggleChecklistItem', async (req) => {
  const parsed = ToggleChecklistInputSchema.safeParse(req.payload);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join('; '));
  }
  const report = await toggleChecklistItem(
    parsed.data.issueKey,
    parsed.data.itemId,
    parsed.data.completed
  );
  return { report };
});

export const handler = resolver.getDefinitions();

interface BitbucketMergeCheckEvent {
  pullrequest?: {
    id?: number | string;
    title?: string;
    description?: string;
    source?: { branch?: { name?: string } };
  };
  repository?: {
    slug?: string;
    workspace?: { slug?: string };
  };
}

/**
 * Bitbucket Cloud custom merge check handler.
 * Links PR title/branch/description Jira keys to Jira AC + Confluence docs + PR diff.
 */
export async function mergeCheckHandler(event: BitbucketMergeCheckEvent) {
  const prTitle = event.pullrequest?.title ?? '';
  const prDesc = event.pullrequest?.description ?? '';
  const branchName = event.pullrequest?.source?.branch?.name ?? '';
  const prId = String(event.pullrequest?.id ?? '');
  const workspace = event.repository?.workspace?.slug ?? '';
  const repoSlug = event.repository?.slug ?? '';

  const candidateKeys = extractJiraKeysFromText(`${prTitle} ${branchName} ${prDesc}`);
  const primaryKey = candidateKeys[0];

  if (!primaryKey) {
    return {
      success: false,
      message: 'ContextGuard: Include a Jira issue key (e.g. PROJ-123) in the PR title or branch name.'
    };
  }

  try {
    const [{ jira, discoveredLinks }, pr] = await Promise.all([
      fetchJiraIssueContext(primaryKey),
      workspace && repoSlug && prId
        ? fetchBitbucketPullRequest(workspace, repoSlug, prId)
        : Promise.resolve(null)
    ]);

    const confluenceDocs = await fetchConfluenceContext(
      primaryKey,
      discoveredLinks.confluencePageIds
    );
    const { findings, readinessScore, status } = runDeterministicChecks(jira, confluenceDocs, pr);

    if (status === 'BLOCKED') {
      const topBlockers = findings
        .filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH')
        .slice(0, 3)
        .map((f) => `[${f.ruleId}] ${f.title}`)
        .join(' | ');

      return {
        success: false,
        message: `ContextGuard blocked merge (Score ${readinessScore}/100 for ${primaryKey}): ${topBlockers}`
      };
    }

    return {
      success: true,
      message: `ContextGuard passed (${status}, Score ${readinessScore}/100 for ${primaryKey}).`
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    return {
      success: false,
      message: `ContextGuard evaluation error for ${primaryKey}: ${msg}`
    };
  }
}

/**
 * Rovo Agent action: analyze-pr-readiness
 */
export async function rovoAnalyzePrHandler(payload: unknown) {
  const parsed = RovoAnalyzeInputSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      error: `Invalid input: ${parsed.error.issues.map((i) => i.message).join('; ')}`
    };
  }

  const report = await analyzeIssueContext({
    issueKey: parsed.data.issueKey,
    prUrl: parsed.data.prUrl,
    forceRefresh: true
  });

  return {
    issueKey: report.issueKey,
    readinessScore: report.readinessScore,
    status: report.status,
    summary: report.aiSummary.executiveSummary,
    criticalFindings: report.findings.filter(
      (f) => f.severity === 'CRITICAL' || f.severity === 'HIGH'
    ),
    checklistCount: report.checklist.length
  };
}

/**
 * Rovo Agent action: triage-incident-context
 */
export async function rovoTriageIncidentHandler(payload: unknown) {
  const parsed = RovoAnalyzeInputSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      error: `Invalid input: ${parsed.error.issues.map((i) => i.message).join('; ')}`
    };
  }

  const report = await analyzeIssueContext({
    issueKey: parsed.data.issueKey,
    prUrl: parsed.data.prUrl,
    forceRefresh: true
  });

  return {
    issueKey: report.issueKey,
    isIncident: report.jira.isIncident,
    priority: report.jira.priority,
    readinessScore: report.readinessScore,
    linkedRunbooks: report.confluenceDocs.map((d) => ({
      title: d.title,
      hasRunbook: d.hasRunbook,
      hasRollbackSection: d.hasRollbackSection
    })),
    incidentTriageNotes: report.aiSummary.incidentTriageNotes,
    recommendedActions: report.aiSummary.recommendedActions
  };
}
