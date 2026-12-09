import api, { route } from '@forge/api';
import { DiffFile, PullRequestContext } from '../types/index.js';
import { MAX_DIFF_LENGTH } from '../validators/input.js';

const TEST_FILE_PATTERN = /(?:^|\/)(?:__tests__|tests?|spec)\/|(?:\.test|\.spec|_test)\.[cm]?[jt]sx?$|_test\.py$|test_[^/]+\.py$/i;
const MIGRATION_OR_SCHEMA_PATTERN = /(?:migration|schema|prisma|drizzle|alembic|flyway|liquibase|sql$)/i;
const AUTH_SECURITY_PATTERN = /(?:auth|oauth|jwt|session|rbac|permission|acl|secret|crypto|token|security|middleware|policy|webhook|billing|payment)/i;

/**
 * Parses a unified diff string into structured file entries with exact added/removed line numbers.
 */
export function parseUnifiedDiff(rawDiff: string): {
  files: DiffFile[];
  totalAdditions: number;
  totalDeletions: number;
  rawDiffTruncated: boolean;
} {
  const truncated = rawDiff.length > MAX_DIFF_LENGTH;
  const diffText = truncated ? rawDiff.slice(0, MAX_DIFF_LENGTH) : rawDiff;
  const lines = diffText.split(/\r?\n/);

  const files: DiffFile[] = [];
  let currentFile: DiffFile | null = null;
  let newLineNum = 0;
  let oldLineNum = 0;

  const pushCurrent = () => {
    if (currentFile) {
      files.push(currentFile);
    }
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      pushCurrent();
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      const path = match?.[2] ?? 'unknown';
      currentFile = createDiffFile(path);
      continue;
    }

    if (line.startsWith('+++ b/')) {
      const path = line.slice(6).trim();
      if (!currentFile) {
        currentFile = createDiffFile(path);
      } else if (path && path !== '/dev/null') {
        currentFile = createDiffFile(path);
      }
      continue;
    }

    if (line.startsWith('--- ')) {
      continue;
    }

    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunkMatch) {
      oldLineNum = Number.parseInt(hunkMatch[1] ?? '0', 10);
      newLineNum = Number.parseInt(hunkMatch[2] ?? '0', 10);
      continue;
    }

    if (!currentFile) continue;

    if (line.startsWith('+') && !line.startsWith('+++')) {
      currentFile.additions += 1;
      currentFile.addedLines.push({ lineNumber: newLineNum, content: line.slice(1) });
      newLineNum += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      currentFile.deletions += 1;
      currentFile.removedLines.push({ lineNumber: oldLineNum, content: line.slice(1) });
      oldLineNum += 1;
    } else if (line.startsWith(' ')) {
      oldLineNum += 1;
      newLineNum += 1;
    }
  }

  pushCurrent();

  const totalAdditions = files.reduce((sum, f) => sum + f.additions, 0);
  const totalDeletions = files.reduce((sum, f) => sum + f.deletions, 0);

  return { files, totalAdditions, totalDeletions, rawDiffTruncated: truncated };
}

function createDiffFile(path: string): DiffFile {
  return {
    path,
    additions: 0,
    deletions: 0,
    isTestFile: TEST_FILE_PATTERN.test(path),
    isMigrationOrSchema: MIGRATION_OR_SCHEMA_PATTERN.test(path),
    isAuthOrSecuritySensitive: AUTH_SECURITY_PATTERN.test(path),
    addedLines: [],
    removedLines: []
  };
}

export async function fetchBitbucketPullRequest(
  workspace: string,
  repoSlug: string,
  pullRequestId: string
): Promise<PullRequestContext> {
  const [metaRes, diffRes] = await Promise.all([
    api
      .asApp()
      .requestBitbucket(route`/2.0/repositories/${workspace}/${repoSlug}/pullrequests/${pullRequestId}`, {
        headers: { Accept: 'application/json' }
      }),
    api
      .asApp()
      .requestBitbucket(route`/2.0/repositories/${workspace}/${repoSlug}/pullrequests/${pullRequestId}/diff`, {
        headers: { Accept: 'text/plain' }
      })
  ]);

  if (!metaRes.ok) {
    throw new Error(`Bitbucket PR metadata fetch failed (${metaRes.status})`);
  }
  if (!diffRes.ok) {
    throw new Error(`Bitbucket PR diff fetch failed (${diffRes.status})`);
  }

  const meta = (await metaRes.json()) as {
    title?: string;
    author?: { display_name?: string };
    links?: { html?: { href?: string } };
  };
  const rawDiff = await diffRes.text();
  const parsed = parseUnifiedDiff(rawDiff);

  return {
    source: 'bitbucket',
    title: meta.title ?? `Bitbucket PR #${pullRequestId}`,
    url: meta.links?.html?.href,
    author: meta.author?.display_name,
    ...parsed
  };
}

export async function fetchGitHubPullRequest(
  owner: string,
  repo: string,
  pullNumber: string
): Promise<PullRequestContext> {
  const headers: Record<string, string> = {
    'User-Agent': 'ContextGuard-Forge-App/1.0'
  };
  const token = process.env.GITHUB_TOKEN;
  if (token && token.trim().length > 0) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  const [metaRes, diffRes] = await Promise.all([
    api.fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(pullNumber)}`, {
      headers: { ...headers, Accept: 'application/vnd.github+json' }
    }),
    api.fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(pullNumber)}`, {
      headers: { ...headers, Accept: 'application/vnd.github.v3.diff' }
    })
  ]);

  if (!metaRes.ok) {
    throw new Error(`GitHub PR metadata fetch failed (${metaRes.status})`);
  }
  if (!diffRes.ok) {
    throw new Error(`GitHub PR diff fetch failed (${diffRes.status})`);
  }

  const meta = (await metaRes.json()) as {
    title?: string;
    html_url?: string;
    user?: { login?: string };
  };
  const rawDiff = await diffRes.text();
  const parsed = parseUnifiedDiff(rawDiff);

  return {
    source: 'github',
    title: meta.title ?? `GitHub PR #${pullNumber}`,
    url: meta.html_url,
    author: meta.user?.login,
    ...parsed
  };
}

export async function resolvePullRequestContext(
  prUrl?: string,
  rawDiff?: string
): Promise<PullRequestContext | null> {
  if (rawDiff && rawDiff.trim().length > 0) {
    const parsed = parseUnifiedDiff(rawDiff);
    return {
      source: 'manual_diff',
      title: 'Submitted Unified Diff',
      url: prUrl || undefined,
      ...parsed
    };
  }

  if (!prUrl || prUrl.trim().length === 0) {
    return null;
  }

  const bbMatch = prUrl.match(/^https:\/\/bitbucket\.org\/([^/]+)\/([^/]+)\/pull-requests\/(\d+)/);
  if (bbMatch?.[1] && bbMatch[2] && bbMatch[3]) {
    return fetchBitbucketPullRequest(bbMatch[1], bbMatch[2], bbMatch[3]);
  }

  const ghMatch = prUrl.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
  if (ghMatch?.[1] && ghMatch[2] && ghMatch[3]) {
    return fetchGitHubPullRequest(ghMatch[1], ghMatch[2], ghMatch[3]);
  }

  throw new Error('Unsupported PR URL. Provide a Bitbucket Cloud or GitHub PR URL.');
}
