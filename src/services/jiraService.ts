import api, { route } from '@forge/api';
import { AcceptanceCriterion, JiraIssueContext } from '../types/index.js';
import { extractJiraKeysFromText } from '../validators/input.js';

interface AdfNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
}

interface JiraRemoteLink {
  object?: {
    url?: string;
    title?: string;
  };
}

interface JiraIssueApiResponse {
  key: string;
  fields: {
    summary?: string;
    description?: AdfNode | string | null;
    issuetype?: { name?: string };
    status?: { name?: string };
    priority?: { name?: string };
    labels?: string[];
    issuelinks?: Array<{
      inwardIssue?: { key?: string };
      outwardIssue?: { key?: string };
    }>;
  };
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'when',
  'then',
  'given',
  'should',
  'must',
  'will',
  'have',
  'user',
  'users',
  'system',
  'ensure',
  'only',
  'able'
]);

/**
 * Recursively converts Atlassian Document Format (ADF) into readable plain text.
 */
export function adfToPlainText(node: AdfNode | string | null | undefined): string {
  if (!node) return '';
  if (typeof node === 'string') return node;

  if (node.type === 'text' && typeof node.text === 'string') {
    return node.text;
  }

  if (node.type === 'hardBreak') {
    return '\n';
  }

  const children = Array.isArray(node.content) ? node.content.map(adfToPlainText) : [];

  if (node.type === 'taskItem') {
    const state = node.attrs?.state === 'DONE' ? '[x]' : '[ ]';
    return `- ${state} ${children.join('')}\n`;
  }

  if (node.type === 'listItem') {
    return `- ${children.join('').trim()}\n`;
  }

  if (
    node.type === 'paragraph' ||
    node.type === 'heading' ||
    node.type === 'blockquote' ||
    node.type === 'codeBlock'
  ) {
    return `${children.join('')}\n`;
  }

  return children.join('');
}

export function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9_/-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  return Array.from(new Set(words)).slice(0, 8);
}

/**
 * Extracts structured Acceptance Criteria from Jira description text.
 */
export function parseAcceptanceCriteria(descriptionText: string): AcceptanceCriterion[] {
  const lines = descriptionText.split(/\r?\n/);
  const criteria: AcceptanceCriterion[] = [];
  let inAcSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^(?:#{1,4}\s*)?(?:acceptance criteria|ac|requirements|definition of done)\s*:?$/i.test(line)) {
      inAcSection = true;
      continue;
    }

    if (/^#{1,4}\s+/.test(line) && inAcSection) {
      inAcSection = false;
    }

    const checkboxMatch = line.match(/^(?:-\s*)?\[(x|X|\s)\]\s+(.+)$/);
    if (checkboxMatch) {
      const checked = checkboxMatch[1]?.toLowerCase() === 'x';
      const text = (checkboxMatch[2] ?? '').trim();
      criteria.push({
        id: `AC-${criteria.length + 1}`,
        text,
        checked,
        keywords: extractKeywords(text)
      });
      continue;
    }

    const bulletOrNumbered = line.match(/^(?:[-*]|\d+[.)])\s+(.+)$/);
    if (bulletOrNumbered && (inAcSection || /^(?:given|when|then|must|should|verify)\b/i.test(bulletOrNumbered[1] ?? ''))) {
      const text = (bulletOrNumbered[1] ?? '').trim();
      criteria.push({
        id: `AC-${criteria.length + 1}`,
        text,
        checked: false,
        keywords: extractKeywords(text)
      });
      continue;
    }

    if (inAcSection && line.length > 8) {
      criteria.push({
        id: `AC-${criteria.length + 1}`,
        text: line,
        checked: false,
        keywords: extractKeywords(line)
      });
    }
  }

  return criteria;
}

export interface DiscoveredLinks {
  confluencePageIds: string[];
  prUrls: string[];
}

export function extractLinksFromRemoteLinksAndText(
  remoteUrls: string[],
  descriptionText: string
): DiscoveredLinks {
  const confluenceIds = new Set<string>();
  const prUrls = new Set<string>();

  const urlMatches = descriptionText.match(/https:\/\/[^\s)>\]"']+/g) ?? [];
  const allUrls = [...remoteUrls, ...urlMatches];

  for (const rawUrl of allUrls) {
    const pageMatch = rawUrl.match(/\/wiki\/spaces\/[^/]+\/pages\/(\d+)/);
    if (pageMatch?.[1]) {
      confluenceIds.add(pageMatch[1]);
    }
    if (
      /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(rawUrl) ||
      /^https:\/\/bitbucket\.org\/[^/]+\/[^/]+\/pull-requests\/\d+/.test(rawUrl)
    ) {
      prUrls.add(rawUrl.replace(/[.,;]+$/, ''));
    }
  }

  return {
    confluencePageIds: Array.from(confluenceIds),
    prUrls: Array.from(prUrls)
  };
}

export async function fetchJiraIssueContext(issueKey: string): Promise<{
  jira: JiraIssueContext;
  discoveredLinks: DiscoveredLinks;
}> {
  const issueRes = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,issuetype,status,priority,labels,issuelinks`,
    { headers: { Accept: 'application/json' } }
  );

  if (!issueRes.ok) {
    const errText = await issueRes.text();
    throw new Error(`Failed to fetch Jira issue ${issueKey} (${issueRes.status}): ${errText.slice(0, 200)}`);
  }

  const issueData = (await issueRes.json()) as JiraIssueApiResponse;
  const descriptionText = adfToPlainText(issueData.fields.description);
  const issueType = issueData.fields.issuetype?.name ?? 'Task';
  const labels = issueData.fields.labels ?? [];
  const priority = issueData.fields.priority?.name ?? 'Medium';

  const isIncident =
    /incident|bug|outage|sev/i.test(issueType) ||
    labels.some((l) => /incident|sev[0-2]|outage|hotfix|p0|p1/i.test(l)) ||
    /highest|blocker|critical/i.test(priority);

  const linkedKeys = new Set<string>();
  for (const link of issueData.fields.issuelinks ?? []) {
    if (link.inwardIssue?.key) linkedKeys.add(link.inwardIssue.key);
    if (link.outwardIssue?.key) linkedKeys.add(link.outwardIssue.key);
  }
  for (const key of extractJiraKeysFromText(descriptionText)) {
    if (key !== issueKey) linkedKeys.add(key);
  }

  let remoteUrls: string[] = [];
  try {
    const remoteRes = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
      headers: { Accept: 'application/json' }
    });
    if (remoteRes.ok) {
      const links = (await remoteRes.json()) as JiraRemoteLink[];
      remoteUrls = links.map((l) => l.object?.url).filter((u): u is string => typeof u === 'string');
    }
  } catch {
    // Non-fatal: continue even if remote links endpoint is unavailable
  }

  const discoveredLinks = extractLinksFromRemoteLinksAndText(remoteUrls, descriptionText);

  return {
    jira: {
      key: issueData.key,
      summary: issueData.fields.summary ?? '',
      issueType,
      status: issueData.fields.status?.name ?? 'Unknown',
      priority,
      labels,
      descriptionText,
      acceptanceCriteria: parseAcceptanceCriteria(descriptionText),
      isIncident,
      linkedIssueKeys: Array.from(linkedKeys)
    },
    discoveredLinks
  };
}
