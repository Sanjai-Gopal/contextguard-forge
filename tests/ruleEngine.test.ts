import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/services/diffService.js';
import { runDeterministicChecks } from '../src/services/ruleEngine.js';
import { ConfluenceDocContext, JiraIssueContext, PullRequestContext } from '../src/types/index.js';

const baseJira: JiraIssueContext = {
  key: 'PAY-42',
  summary: 'Enforce webhook signature verification',
  issueType: 'Story',
  status: 'In Progress',
  priority: 'High',
  labels: ['security'],
  descriptionText: 'Acceptance Criteria:\n- [ ] Verify webhook HMAC signature before processing',
  acceptanceCriteria: [
    {
      id: 'AC-1',
      text: 'Verify webhook HMAC signature before processing',
      checked: false,
      keywords: ['verify', 'webhook', 'hmac', 'signature', 'processing']
    }
  ],
  isIncident: false,
  linkedIssueKeys: []
};

const baseDoc: ConfluenceDocContext = {
  id: '1001',
  title: 'Payments Architecture ADR',
  url: '/wiki/spaces/PAY/pages/1001',
  excerpt: 'All webhooks must verify HMAC signatures.',
  constraints: ['All webhooks must verify HMAC signatures.'],
  hasRunbook: true,
  hasRollbackSection: true
};

describe('runDeterministicChecks', () => {
  it('flags hardcoded secrets and blocks merge', () => {
    const rawDiff = [
      'diff --git a/src/webhook/handler.ts b/src/webhook/handler.ts',
      '--- a/src/webhook/handler.ts',
      '+++ b/src/webhook/handler.ts',
      '@@ -1,1 +1,3 @@',
      '+const apiKey = "sk_live_super_secret_token_123456";',
      '+eval(req.body.payload);'
    ].join('\n');

    const pr: PullRequestContext = {
      source: 'github',
      title: 'PAY-42 webhook handler',
      ...parseUnifiedDiff(rawDiff)
    };

    const result = runDeterministicChecks(baseJira, [baseDoc], pr);
    expect(result.status).toBe('BLOCKED');
    expect(result.readinessScore).toBeLessThan(50);
    expect(result.findings.some((f) => f.ruleId === 'SEC-001')).toBe(true);
    expect(result.findings.some((f) => f.ruleId === 'SEC-002')).toBe(true);
    expect(result.findings.some((f) => f.ruleId === 'TST-001')).toBe(true);
  });

  it('passes cleanly when tests, AC coverage, and Confluence docs are present without risky code', () => {
    const rawDiff = [
      'diff --git a/src/orders/processor.ts b/src/orders/processor.ts',
      '--- a/src/orders/processor.ts',
      '+++ b/src/orders/processor.ts',
      '@@ -1,1 +1,2 @@',
      '+export function verifyOrderProcessing(sig: string) { return sig.length > 0; }',
      'diff --git a/tests/orders/processor.test.ts b/tests/orders/processor.test.ts',
      '--- /dev/null',
      '+++ b/tests/orders/processor.test.ts',
      '@@ -0,0 +1,2 @@',
      '+import { verifyOrderProcessing } from "../../src/orders/processor";',
      '+expect(verifyOrderProcessing("abc")).toBe(true);'
    ].join('\n');

    const pr: PullRequestContext = {
      source: 'bitbucket',
      title: 'PAY-42 verify webhook HMAC signature',
      ...parseUnifiedDiff(rawDiff)
    };

    const result = runDeterministicChecks(baseJira, [baseDoc], pr);
    expect(result.status).toBe('READY');
    expect(result.readinessScore).toBe(100);
    expect(result.findings).toHaveLength(0);
  });

  it('flags missing runbook on incident issues', () => {
    const incidentJira: JiraIssueContext = {
      ...baseJira,
      key: 'INC-99',
      issueType: 'Incident',
      isIncident: true
    };
    const result = runDeterministicChecks(incidentJira, [], null);
    expect(result.findings.some((f) => f.ruleId === 'ARCH-001' && f.severity === 'HIGH')).toBe(true);
  });
});
