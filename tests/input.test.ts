import { describe, expect, it } from 'vitest';
import {
  AnalyzeContextInputSchema,
  ConfluencePageIdSchema,
  JiraIssueKeySchema,
  MAX_DIFF_LENGTH,
  SafeExternalUrlSchema,
  extractJiraKeysFromText,
  sanitizeQueryLiteral
} from '../src/validators/input.js';

describe('input validators', () => {
  it('validates valid Jira issue keys and rejects malformed keys', () => {
    expect(JiraIssueKeySchema.safeParse('PROJ-123').success).toBe(true);
    expect(JiraIssueKeySchema.safeParse('SEC_OPS-42').success).toBe(true);
    expect(JiraIssueKeySchema.safeParse('proj-123').success).toBe(false);
    expect(JiraIssueKeySchema.safeParse('PROJ-123; DROP TABLE').success).toBe(false);
  });

  it('validates Confluence page IDs as numeric strings', () => {
    expect(ConfluencePageIdSchema.safeParse('987654321').success).toBe(true);
    expect(ConfluencePageIdSchema.safeParse('abc123').success).toBe(false);
  });

  it('allows only HTTPS URLs on github.com, bitbucket.org, or *.atlassian.net', () => {
    expect(SafeExternalUrlSchema.safeParse('https://github.com/org/repo/pull/10').success).toBe(true);
    expect(SafeExternalUrlSchema.safeParse('https://bitbucket.org/ws/repo/pull-requests/5').success).toBe(true);
    expect(SafeExternalUrlSchema.safeParse('https://team.atlassian.net/wiki/spaces/ENG/pages/123').success).toBe(true);
    expect(SafeExternalUrlSchema.safeParse('http://github.com/org/repo/pull/10').success).toBe(false);
    expect(SafeExternalUrlSchema.safeParse('https://169.254.169.254/latest/meta-data').success).toBe(false);
    expect(SafeExternalUrlSchema.safeParse('https://evil.example.com/pull/1').success).toBe(false);
  });

  it('enforces diff size limit', () => {
    const oversized = 'a'.repeat(MAX_DIFF_LENGTH + 1);
    const result = AnalyzeContextInputSchema.safeParse({
      issueKey: 'PROJ-1',
      rawDiff: oversized
    });
    expect(result.success).toBe(false);
  });

  it('sanitizes CQL/JQL string literals', () => {
    expect(sanitizeQueryLiteral('PROJ-1" OR type="user\n')).toBe('PROJ-1\\" OR type=\\"user');
  });

  it('extracts unique Jira keys from PR titles and branches', () => {
    const keys = extractJiraKeysFromText('feat(PROJ-101): fix auth bug from PROJ-101 and INC-7');
    expect(keys).toEqual(['PROJ-101', 'INC-7']);
  });
});
