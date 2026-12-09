import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeIssueContext } from '../src/services/guardService.js';

const kvsStore = new Map<string, unknown>();

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key: string) => kvsStore.get(key),
    set: async (key: string, val: unknown) => {
      kvsStore.set(key, val);
    }
  }
}));

vi.mock('@forge/api', () => {
  const route = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, s, i) => acc + s + String(values[i] ?? ''), '');

  return {
    route,
    default: {
      fetch: vi.fn(),
      asApp: () => ({
        requestJira: async (url: string) => {
          if (url.includes('/remotelink')) {
            return {
              ok: true,
              json: async () => [
                { object: { url: 'https://team.atlassian.net/wiki/spaces/ENG/pages/555123' } }
              ]
            };
          }
          return {
            ok: true,
            json: async () => ({
              key: 'SEC-77',
              fields: {
                summary: 'Sanitize webhook payload',
                issuetype: { name: 'Story' },
                status: { name: 'In Review' },
                priority: { name: 'High' },
                labels: ['security'],
                description: {
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: 'Acceptance Criteria:' }]
                    },
                    {
                      type: 'taskList',
                      content: [
                        {
                          type: 'taskItem',
                          attrs: { state: 'TODO' },
                          content: [{ type: 'text', text: 'Validate webhook signature header' }]
                        }
                      ]
                    }
                  ]
                }
              }
            })
          };
        },
        requestConfluence: async (url: string) => {
          if (url.includes('/wiki/api/v2/pages/555123')) {
            return {
              ok: true,
              json: async () => ({
                id: '555123',
                title: 'Webhook Security Spec',
                _links: { webui: '/spaces/ENG/pages/555123' },
                body: {
                  storage: {
                    value: '<p>Services must validate HMAC signature headers.</p>'
                  }
                }
              })
            };
          }
          return { ok: true, json: async () => ({ results: [] }) };
        },
        requestBitbucket: async () => ({ ok: false, status: 404 })
      })
    }
  };
});

describe('guardService', () => {
  beforeEach(() => {
    kvsStore.clear();
  });

  it('correlates Jira AC, Confluence spec, and unified diff and persists to Forge KVS', async () => {
    const rawDiff = [
      'diff --git a/src/webhook/verify.ts b/src/webhook/verify.ts',
      '--- a/src/webhook/verify.ts',
      '+++ b/src/webhook/verify.ts',
      '@@ -1,1 +1,2 @@',
      '+export function validateWebhookSignature(header: string) { return Boolean(header); }',
      'diff --git a/tests/webhook/verify.test.ts b/tests/webhook/verify.test.ts',
      '--- /dev/null',
      '+++ b/tests/webhook/verify.test.ts',
      '@@ -0,0 +1,2 @@',
      '+import { validateWebhookSignature } from "../../src/webhook/verify";',
      '+expect(validateWebhookSignature("sig")).toBe(true);'
    ].join('\n');

    const report = await analyzeIssueContext({
      issueKey: 'SEC-77',
      rawDiff,
      forceRefresh: true
    });

    expect(report.issueKey).toBe('SEC-77');
    expect(report.jira.acceptanceCriteria).toHaveLength(1);
    expect(report.confluenceDocs).toHaveLength(1);
    expect(report.confluenceDocs[0]?.title).toBe('Webhook Security Spec');
    expect(report.pullRequest?.files).toHaveLength(2);
    expect(report.readinessScore).toBeGreaterThanOrEqual(80);
    expect(kvsStore.has('contextguard:report:SEC-77')).toBe(true);
  });
});
