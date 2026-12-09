import { z } from 'zod';

export const MAX_DIFF_LENGTH = 200_000;
export const MAX_CONFLUENCE_PAGE_IDS = 10;

export const JiraIssueKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]{1,19}-\d{1,8}$/, 'Invalid Jira issue key format (expected e.g. PROJ-123)');

export const ConfluencePageIdSchema = z
  .string()
  .trim()
  .regex(/^\d{1,20}$/, 'Invalid Confluence page ID (must be numeric)');

export const SafeExternalUrlSchema = z
  .string()
  .trim()
  .url('Invalid URL format')
  .refine(
    (url) => {
      try {
        const parsed = new URL(url);
        return (
          parsed.protocol === 'https:' &&
          (parsed.hostname === 'github.com' ||
            parsed.hostname === 'bitbucket.org' ||
            parsed.hostname.endsWith('.atlassian.net'))
        );
      } catch {
        return false;
      }
    },
    { message: 'Only HTTPS URLs on github.com, bitbucket.org, or *.atlassian.net are allowed' }
  );

export const AnalyzeContextInputSchema = z.object({
  issueKey: JiraIssueKeySchema,
  prUrl: SafeExternalUrlSchema.optional().or(z.literal('')),
  rawDiff: z
    .string()
    .max(MAX_DIFF_LENGTH, `Diff exceeds maximum allowed size (${MAX_DIFF_LENGTH} characters)`)
    .optional(),
  confluencePageIds: z
    .array(ConfluencePageIdSchema)
    .max(MAX_CONFLUENCE_PAGE_IDS, `At most ${MAX_CONFLUENCE_PAGE_IDS} Confluence pages allowed`)
    .optional(),
  forceRefresh: z.boolean().optional()
});
export type AnalyzeContextInput = z.infer<typeof AnalyzeContextInputSchema>;

export const ToggleChecklistInputSchema = z.object({
  issueKey: JiraIssueKeySchema,
  itemId: z.string().trim().min(1).max(120),
  completed: z.boolean()
});
export type ToggleChecklistInput = z.infer<typeof ToggleChecklistInputSchema>;

export const RovoAnalyzeInputSchema = z.object({
  issueKey: JiraIssueKeySchema,
  prUrl: SafeExternalUrlSchema.optional()
});

/**
 * Escapes double quotes and backslashes for safe inclusion inside CQL/JQL quoted string literals.
 */
export function sanitizeQueryLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n\t]/g, ' ').trim();
}

/**
 * Extracts Jira issue keys (e.g. PROJ-123) from arbitrary text such as PR titles or branch names.
 */
export function extractJiraKeysFromText(text: string): string[] {
  const matches = text.match(/\b[A-Z][A-Z0-9_]{1,19}-\d{1,8}\b/g);
  if (!matches) return [];
  return Array.from(new Set(matches));
}
