import api from '@forge/api';
import {
  AIReviewSummary,
  AIReviewSummarySchema,
  ConfluenceDocContext,
  DeterministicFinding,
  JiraIssueContext,
  PullRequestContext
} from '../types/index.js';

/**
 * Generates a deterministic, zero-hallucination review summary when no external LLM key is configured
 * or when an external LLM response fails schema validation.
 */
export function buildDeterministicFallbackSummary(
  jira: JiraIssueContext,
  confluenceDocs: ConfluenceDocContext[],
  pr: PullRequestContext | null,
  findings: DeterministicFinding[],
  readinessScore: number
): AIReviewSummary {
  const criticalCount = findings.filter((f) => f.severity === 'CRITICAL').length;
  const highCount = findings.filter((f) => f.severity === 'HIGH').length;

  const prLabel = pr
    ? `${pr.files.length} file(s) (+${pr.totalAdditions}/-${pr.totalDeletions} lines)`
    : 'no PR diff attached';

  const executiveSummary =
    `${jira.key} (${jira.issueType}) scored ${readinessScore}/100 with ${findings.length} finding(s) ` +
    `(${criticalCount} critical, ${highCount} high) across ${prLabel} and ${confluenceDocs.length} linked Confluence doc(s).`;

  const requirementGaps = findings
    .filter((f) => f.category === 'REQUIREMENTS' || f.category === 'TESTING')
    .map((f) => `${f.title}: ${f.recommendation}`)
    .slice(0, 6);

  const securityAndRegressionNotes = findings
    .filter((f) => f.category === 'SECURITY' || f.category === 'REGRESSION')
    .map((f) => `${f.severity} [${f.ruleId}] ${f.title}${f.filePath ? ` in ${f.filePath}` : ''}`)
    .slice(0, 6);

  const incidentTriageNotes = jira.isIncident
    ? [
        `Incident triage active for ${jira.key} (priority: ${jira.priority}).`,
        ...findings
          .filter((f) => f.category === 'INCIDENT_TRIAGE' || f.category === 'REGRESSION')
          .map((f) => `${f.title}: ${f.recommendation}`)
      ].slice(0, 6)
    : [];

  const recommendedActions = Array.from(new Set(findings.map((f) => f.recommendation))).slice(0, 6);

  return {
    mode: 'deterministic-fallback',
    provider: 'ContextGuard Deterministic Engine',
    executiveSummary,
    requirementGaps,
    securityAndRegressionNotes,
    incidentTriageNotes,
    recommendedActions:
      recommendedActions.length > 0
        ? recommendedActions
        : ['All deterministic readiness checks passed. Proceed with standard peer review.'],
    confidence: 0.92
  };
}

function buildPromptPayload(
  jira: JiraIssueContext,
  confluenceDocs: ConfluenceDocContext[],
  pr: PullRequestContext | null,
  findings: DeterministicFinding[]
): string {
  const compactContext = {
    jira: {
      key: jira.key,
      summary: jira.summary,
      issueType: jira.issueType,
      priority: jira.priority,
      isIncident: jira.isIncident,
      acceptanceCriteria: jira.acceptanceCriteria.map((a) => `${a.id}: ${a.text}`)
    },
    confluence: confluenceDocs.map((d) => ({
      title: d.title,
      hasRunbook: d.hasRunbook,
      hasRollbackSection: d.hasRollbackSection,
      constraints: d.constraints.slice(0, 4)
    })),
    pr: pr
      ? {
          source: pr.source,
          title: pr.title,
          totalAdditions: pr.totalAdditions,
          totalDeletions: pr.totalDeletions,
          files: pr.files.slice(0, 15).map((f) => ({
            path: f.path,
            additions: f.additions,
            deletions: f.deletions,
            isTestFile: f.isTestFile
          }))
        }
      : null,
    deterministicFindings: findings.slice(0, 12).map((f) => ({
      ruleId: f.ruleId,
      severity: f.severity,
      title: f.title,
      filePath: f.filePath
    }))
  };

  return (
    'You are ContextGuard AI. Return ONLY valid JSON matching: ' +
    '{ "executiveSummary": string, "requirementGaps": string[], "securityAndRegressionNotes": string[], "incidentTriageNotes": string[], "recommendedActions": string[], "confidence": number }. ' +
    'Base every statement strictly on the provided context without inventing files or requirements.\n\n' +
    JSON.stringify(compactContext)
  );
}

/**
 * Generates an AI review summary using configured Forge environment variables (AI_PROVIDER, AI_API_KEY, AI_MODEL).
 * Falls back cleanly to deterministic synthesis if no key is configured or if external validation fails.
 */
export async function generateAIReviewSummary(
  jira: JiraIssueContext,
  confluenceDocs: ConfluenceDocContext[],
  pr: PullRequestContext | null,
  findings: DeterministicFinding[],
  readinessScore: number
): Promise<AIReviewSummary> {
  const apiKey = process.env.AI_API_KEY?.trim();
  const provider = (process.env.AI_PROVIDER ?? 'openai').trim().toLowerCase();
  const model = (process.env.AI_MODEL ?? 'gpt-4o-mini').trim();

  if (!apiKey) {
    return buildDeterministicFallbackSummary(jira, confluenceDocs, pr, findings, readinessScore);
  }

  try {
    const prompt = buildPromptPayload(jira, confluenceDocs, pr, findings);
    let rawJsonText = '';

    if (provider === 'openai') {
      const res = await api.fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (!res.ok) throw new Error(`OpenAI API error ${res.status}`);
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      rawJsonText = data.choices?.[0]?.message?.content ?? '';
    } else if (provider === 'gemini') {
      const geminiModel = process.env.AI_MODEL ?? 'gemini-2.0-flash';
      const res = await api.fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json'
            }
          })
        }
      );
      if (!res.ok) throw new Error(`Gemini API error ${res.status}`);
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    } else {
      return buildDeterministicFallbackSummary(jira, confluenceDocs, pr, findings, readinessScore);
    }

    const parsedUnknown: unknown = JSON.parse(rawJsonText);
    const validated = AIReviewSummarySchema.safeParse({
      ...(typeof parsedUnknown === 'object' && parsedUnknown !== null ? parsedUnknown : {}),
      mode: 'llm',
      provider: `${provider}:${model}`
    });

    if (validated.success) {
      return validated.data;
    }
  } catch (err) {
    console.warn('AI review fallback triggered:', err instanceof Error ? err.message : 'unknown error');
  }

  return buildDeterministicFallbackSummary(jira, confluenceDocs, pr, findings, readinessScore);
}
