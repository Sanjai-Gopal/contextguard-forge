import api, { route } from '@forge/api';
import { ConfluenceDocContext } from '../types/index.js';
import { sanitizeQueryLiteral } from '../validators/input.js';

interface ConfluencePageV2Response {
  id: string;
  title: string;
  spaceId?: string;
  _links?: {
    webui?: string;
    base?: string;
  };
  body?: {
    storage?: {
      value?: string;
    };
  };
}

interface ConfluenceSearchResponse {
  results?: Array<{
    id: string;
    title: string;
    _links?: { webui?: string };
    space?: { key?: string };
    body?: { storage?: { value?: string } };
  }>;
}

/**
 * Strips Confluence XHTML storage tags into clean readable text.
 */
export function stripConfluenceHtml(html: string): string {
  return html
    .replace(/<ac:structured-macro[^>]*>[\s\S]*?<\/ac:structured-macro>/gi, ' ')
    .replace(/<\/(p|li|h[1-6]|tr|div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * Extracts architectural, security, and operational constraints from Confluence page text.
 */
export function extractConstraintsFromDoc(text: string): {
  constraints: string[];
  hasRunbook: boolean;
  hasRollbackSection: boolean;
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 15 && l.length < 280);

  const constraintPattern =
    /\b(must|shall|required|never|prohibited|always|slo|sla|encrypt|authentication|authorization|rate limit|rollback|backward[- ]compat|idempotent|validate)\b/i;

  const constraints = Array.from(new Set(lines.filter((l) => constraintPattern.test(l)))).slice(0, 8);
  const hasRunbook = /\b(runbook|playbook|incident response|mitigation|escalation|on-call)\b/i.test(text);
  const hasRollbackSection = /\b(rollback|revert|backout plan|feature flag disable)\b/i.test(text);

  return { constraints, hasRunbook, hasRollbackSection };
}

export async function fetchConfluenceContext(
  issueKey: string,
  explicitPageIds: string[] = []
): Promise<ConfluenceDocContext[]> {
  const docs = new Map<string, ConfluenceDocContext>();

  for (const pageId of explicitPageIds.slice(0, 6)) {
    try {
      const res = await api
        .asApp()
        .requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, {
          headers: { Accept: 'application/json' }
        });
      if (!res.ok) continue;
      const page = (await res.json()) as ConfluencePageV2Response;
      const plain = stripConfluenceHtml(page.body?.storage?.value ?? '');
      const { constraints, hasRunbook, hasRollbackSection } = extractConstraintsFromDoc(plain);
      docs.set(page.id, {
        id: page.id,
        title: page.title,
        url: page._links?.webui ? `/wiki${page._links.webui}` : `/wiki/pages/viewpage.action?pageId=${page.id}`,
        excerpt: plain.slice(0, 800),
        constraints,
        hasRunbook,
        hasRollbackSection
      });
    } catch {
      // Skip inaccessible page IDs without failing the whole guard analysis
    }
  }

  // Also search Confluence for pages mentioning the Jira issue key
  try {
    const safeKey = sanitizeQueryLiteral(issueKey);
    const cql = `type = page AND text ~ "${safeKey}"`;
    const searchRes = await api
      .asApp()
      .requestConfluence(route`/wiki/rest/api/content/search?cql=${cql}&limit=4&expand=body.storage,space`, {
        headers: { Accept: 'application/json' }
      });

    if (searchRes.ok) {
      const payload = (await searchRes.json()) as ConfluenceSearchResponse;
      for (const item of payload.results ?? []) {
        if (docs.has(item.id)) continue;
        const plain = stripConfluenceHtml(item.body?.storage?.value ?? '');
        const { constraints, hasRunbook, hasRollbackSection } = extractConstraintsFromDoc(plain);
        docs.set(item.id, {
          id: item.id,
          title: item.title,
          url: item._links?.webui ? `/wiki${item._links.webui}` : `/wiki/pages/viewpage.action?pageId=${item.id}`,
          spaceKey: item.space?.key,
          excerpt: plain.slice(0, 800),
          constraints,
          hasRunbook,
          hasRollbackSection
        });
      }
    }
  } catch {
    // Non-fatal if Confluence search is unavailable or unprovisioned
  }

  return Array.from(docs.values());
}
