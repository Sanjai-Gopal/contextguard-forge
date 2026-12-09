import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  Checkbox,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  TextArea,
  Textfield
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import type { GuardAnalysisReport, ReadinessStatus, RiskSeverity } from '../types/index.js';

interface ReportResponse {
  report: GuardAnalysisReport;
}

function unwrapInvoke<T>(res: T | { body: T }): T {
  return typeof res === 'object' && res !== null && 'body' in res ? res.body : res;
}

function statusAppearance(status: ReadinessStatus): 'success' | 'moved' | 'removed' {
  if (status === 'READY') return 'success';
  if (status === 'NEEDS_ATTENTION') return 'moved';
  return 'removed';
}

function severityAppearance(severity: RiskSeverity): 'removed' | 'moved' | 'inprogress' | 'default' {
  if (severity === 'CRITICAL') return 'removed';
  if (severity === 'HIGH') return 'moved';
  if (severity === 'MEDIUM') return 'inprogress';
  return 'default';
}

const App: React.FC = () => {
  const [issueKey, setIssueKey] = useState<string>('');
  const [prUrl, setPrUrl] = useState<string>('');
  const [rawDiff, setRawDiff] = useState<string>('');
  const [report, setReport] = useState<GuardAnalysisReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    view
      .getContext()
      .then(async (ctx) => {
        const key = String(
          (ctx.extension as { issue?: { key?: string } } | undefined)?.issue?.key ?? ''
        );
        if (!active) return;
        setIssueKey(key);
        if (!key) {
          setError('Unable to determine Jira issue key from context.');
          setLoading(false);
          return;
        }
        const res = unwrapInvoke(
          await invoke<ReportResponse>('getReport', { issueKey: key })
        );
        if (!active) return;
        setReport(res.report);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load ContextGuard report.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleAnalyze = useCallback(async () => {
    if (!issueKey) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = unwrapInvoke(
        await invoke<ReportResponse>('analyzeContext', {
          issueKey,
          prUrl: prUrl.trim() || undefined,
          rawDiff: rawDiff.trim() || undefined,
          forceRefresh: true
        })
      );
      setReport(res.report);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  }, [issueKey, prUrl, rawDiff]);

  const handleToggleChecklist = useCallback(
    async (itemId: string, completed: boolean) => {
      if (!issueKey) return;
      try {
        const res = unwrapInvoke(
          await invoke<ReportResponse>('toggleChecklistItem', {
            issueKey,
            itemId,
            completed
          })
        );
        setReport(res.report);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to update checklist item.');
      }
    },
    [issueKey]
  );

  if (loading) {
    return (
      <Box padding="space.200">
        <Inline space="space.150" alignBlock="center">
          <Spinner size="medium" />
          <Text>Loading ContextGuard AI readiness analysis...</Text>
        </Inline>
      </Box>
    );
  }

  return (
    <Box padding="space.200">
      <Stack space="space.200">
        {error ? (
          <SectionMessage appearance="error" title="ContextGuard Error">
            <Text>{error}</Text>
          </SectionMessage>
        ) : null}

        {report ? (
          <Stack space="space.200">
            <Inline spread="space-between" alignBlock="center">
              <Inline space="space.100" alignBlock="center">
                <Heading as="h3">ContextGuard Readiness</Heading>
                <Lozenge appearance={statusAppearance(report.status)}>{report.status}</Lozenge>
                {report.jira.isIncident ? (
                  <Lozenge appearance="removed">INCIDENT TRIAGE</Lozenge>
                ) : null}
              </Inline>
              <Inline space="space.100" alignBlock="center">
                <Text>
                  <Strong>Score:</Strong>
                </Text>
                <Badge appearance={report.readinessScore >= 80 ? 'added' : 'important'}>
                  {report.readinessScore}
                </Badge>
              </Inline>
            </Inline>

            <SectionMessage
              appearance={report.status === 'BLOCKED' ? 'error' : 'information'}
              title={`AI Review Summary (${report.aiSummary.mode})`}
            >
              <Stack space="space.100">
                <Text>{report.aiSummary.executiveSummary}</Text>
                <Text>
                  <Strong>Linked Context:</Strong> {report.jira.acceptanceCriteria.length} AC item(s)
                  {' · '}
                  {report.confluenceDocs.length} Confluence doc(s)
                  {' · '}
                  {report.pullRequest
                    ? `${report.pullRequest.files.length} PR file(s) (+${report.pullRequest.totalAdditions}/-${report.pullRequest.totalDeletions})`
                    : 'No PR diff attached'}
                </Text>
              </Stack>
            </SectionMessage>

            <Stack space="space.100">
              <Heading as="h4">Deterministic Findings ({report.findings.length})</Heading>
              {report.findings.length === 0 ? (
                <Text>No risk findings detected. All checks passed.</Text>
              ) : (
                report.findings.map((finding) => (
                  <Box key={finding.id} padding="space.100">
                    <Stack space="space.050">
                      <Inline space="space.100" alignBlock="center">
                        <Lozenge appearance={severityAppearance(finding.severity)}>
                          {finding.severity}
                        </Lozenge>
                        <Text>
                          <Strong>[{finding.ruleId}] {finding.title}</Strong>
                        </Text>
                      </Inline>
                      <Text>{finding.description}</Text>
                      {finding.filePath ? (
                        <Text>
                          Location: {finding.filePath}
                          {finding.lineNumber ? `:${finding.lineNumber}` : ''}
                        </Text>
                      ) : null}
                      <Text>
                        <Strong>Fix:</Strong> {finding.recommendation}
                      </Text>
                    </Stack>
                  </Box>
                ))
              )}
            </Stack>

            <Stack space="space.100">
              <Heading as="h4">Reviewer Checklist ({report.checklist.length})</Heading>
              {report.checklist.length === 0 ? (
                <Text>No action items required.</Text>
              ) : (
                report.checklist.map((item) => (
                  <Checkbox
                    key={item.id}
                    name={item.id}
                    label={`[${item.severity}] ${item.title}`}
                    isChecked={item.completed}
                    onChange={() => void handleToggleChecklist(item.id, !item.completed)}
                  />
                ))
              )}
            </Stack>
          </Stack>
        ) : null}

        <Stack space="space.100">
          <Heading as="h4">Attach Pull Request or Unified Diff</Heading>
          <Textfield
            name="prUrl"
            placeholder="https://bitbucket.org/workspace/repo/pull-requests/12 or https://github.com/org/repo/pull/42"
            value={prUrl}
            onChange={(e: { target: { value: string } }) => setPrUrl(e.target.value)}
          />
          <TextArea
            name="rawDiff"
            placeholder="Optional: Paste a unified git diff here for instant evaluation..."
            value={rawDiff}
            onChange={(e: { target: { value: string } }) => setRawDiff(e.target.value)}
          />
          <Button appearance="primary" isDisabled={analyzing} onClick={() => void handleAnalyze()}>
            {analyzing ? 'Analyzing Context...' : 'Run ContextGuard Check'}
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
