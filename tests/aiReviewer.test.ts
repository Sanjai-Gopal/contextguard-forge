import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildDeterministicFallbackSummary,
  generateAIReviewSummary
} from '../src/services/aiReviewer.js';
import { ConfluenceDocContext, DeterministicFinding, JiraIssueContext } from '../src/types/index.js';

const mockFetch = vi.fn();

vi.mock('@forge/api', () => ({
  default: {
    fetch: (...args: unknown[]) => mockFetch(...args)
  }
}));

const sampleJira: JiraIssueContext = {
  key: 'ENG-10',
  summary: 'Add rate limiter to public endpoint',
  issueType: 'Story',
  status: 'In Progress',
  priority: 'High',
  labels: [],
  descriptionText: 'Must enforce 100 req/min.',
  acceptanceCriteria: [],
  isIncident: false,
  linkedIssueKeys: []
};

const sampleDocs: ConfluenceDocContext[] = [];
const sampleFindings: DeterministicFinding[] = [
  {
    id: 'FND-1',
    ruleId: 'TST-001',
    category: 'TESTING',
    severity: 'HIGH',
    title: 'Production code changed without any test file updates',
    description: '1 non-test file modified with 0 test files.',
    recommendation: 'Add unit tests.'
  }
];

describe('aiReviewer', () => {
  afterEach(() => {
    delete process.env.AI_API_KEY;
    delete process.env.AI_PROVIDER;
    delete process.env.AI_MODEL;
    mockFetch.mockReset();
  });

  it('uses deterministic fallback when AI_API_KEY is not set', async () => {
    const summary = await generateAIReviewSummary(sampleJira, sampleDocs, null, sampleFindings, 82);
    expect(summary.mode).toBe('deterministic-fallback');
    expect(summary.executiveSummary).toContain('ENG-10');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('parses and validates structured OpenAI JSON output when configured', async () => {
    process.env.AI_API_KEY = 'test-key-not-real';
    process.env.AI_PROVIDER = 'openai';
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                executiveSummary: 'ENG-10 adds rate limiting but lacks unit test coverage.',
                requirementGaps: ['Missing unit tests for 100 req/min threshold'],
                securityAndRegressionNotes: [],
                incidentTriageNotes: [],
                recommendedActions: ['Add Vitest rate limiter tests'],
                confidence: 0.91
              })
            }
          }
        ]
      })
    });

    const summary = await generateAIReviewSummary(sampleJira, sampleDocs, null, sampleFindings, 82);
    expect(summary.mode).toBe('llm');
    expect(summary.provider).toContain('openai:');
    expect(summary.recommendedActions).toEqual(['Add Vitest rate limiter tests']);
  });

  it('falls back safely if external LLM returns invalid schema', async () => {
    process.env.AI_API_KEY = 'test-key-not-real';
    process.env.AI_PROVIDER = 'openai';
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ invalid: true }) } }]
      })
    });

    const summary = await generateAIReviewSummary(sampleJira, sampleDocs, null, sampleFindings, 82);
    expect(summary.mode).toBe('deterministic-fallback');
    expect(summary).toEqual(
      buildDeterministicFallbackSummary(sampleJira, sampleDocs, null, sampleFindings, 82)
    );
  });
});
