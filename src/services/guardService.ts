import { GuardAnalysisReport } from '../types/index.js';
import { AnalyzeContextInput } from '../validators/input.js';
import { generateAIReviewSummary } from './aiReviewer.js';
import { getStoredReport, mergeChecklistState, saveReport } from './checklistService.js';
import { fetchConfluenceContext } from './confluenceService.js';
import { resolvePullRequestContext } from './diffService.js';
import { fetchJiraIssueContext } from './jiraService.js';
import { runDeterministicChecks } from './ruleEngine.js';

/**
 * Orchestrates Jira, Confluence, and PR diff context gathering, deterministic rule checks,
 * AI summary generation, and Forge KVS persistence.
 */
export async function analyzeIssueContext(input: AnalyzeContextInput): Promise<GuardAnalysisReport> {
  const existing = await getStoredReport(input.issueKey);
  if (existing && !input.forceRefresh && !input.prUrl && !input.rawDiff) {
    return existing;
  }

  const { jira, discoveredLinks } = await fetchJiraIssueContext(input.issueKey);

  const mergedPageIds = Array.from(
    new Set([...(input.confluencePageIds ?? []), ...discoveredLinks.confluencePageIds])
  );
  const selectedPrUrl =
    input.prUrl && input.prUrl.trim().length > 0
      ? input.prUrl.trim()
      : discoveredLinks.prUrls[0];

  const [confluenceDocs, pullRequest] = await Promise.all([
    fetchConfluenceContext(input.issueKey, mergedPageIds),
    resolvePullRequestContext(selectedPrUrl, input.rawDiff)
  ]);

  const { findings, readinessScore, status, checklist } = runDeterministicChecks(
    jira,
    confluenceDocs,
    pullRequest
  );

  const aiSummary = await generateAIReviewSummary(
    jira,
    confluenceDocs,
    pullRequest,
    findings,
    readinessScore
  );

  const mergedChecklist = mergeChecklistState(checklist, existing?.checklist);

  const report: GuardAnalysisReport = {
    issueKey: input.issueKey,
    analyzedAt: new Date().toISOString(),
    readinessScore,
    status,
    jira,
    confluenceDocs,
    pullRequest,
    findings,
    aiSummary,
    checklist: mergedChecklist
  };

  try {
    await saveReport(report);
  } catch (err) {
    console.warn('Failed to persist report to Forge KVS:', err instanceof Error ? err.message : 'unknown');
  }

  return report;
}
