import {
  ChecklistItem,
  ConfluenceDocContext,
  DeterministicFinding,
  JiraIssueContext,
  PullRequestContext,
  ReadinessStatus
} from '../types/index.js';

interface SecurityRule {
  ruleId: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  title: string;
  description: string;
  pattern: RegExp;
  recommendation: string;
}

const SECURITY_RULES: SecurityRule[] = [
  {
    ruleId: 'SEC-001',
    severity: 'CRITICAL',
    title: 'Potential hardcoded secret or API token in diff',
    description: 'Added code matches a credential, private key, or API token pattern.',
    pattern:
      /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|xox[baprs]-[A-Za-z0-9-]{10,}|(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][A-Za-z0-9_\-+=/.]{12,}["'])/i,
    recommendation: 'Remove the hardcoded secret immediately, rotate the credential, and inject via Forge encrypted variables or a secret manager.'
  },
  {
    ruleId: 'SEC-002',
    severity: 'CRITICAL',
    title: 'Dynamic code execution (eval / new Function)',
    description: 'Using eval() or new Function() introduces code injection vulnerabilities.',
    pattern: /\b(?:eval\s*\(|new\s+Function\s*\()/,
    recommendation: 'Replace dynamic evaluation with safe data parsing or explicit dispatch tables.'
  },
  {
    ruleId: 'SEC-003',
    severity: 'HIGH',
    title: 'Potential SQL string interpolation',
    description: 'SQL query appears to concatenate or interpolate variables directly.',
    pattern: /(?:SELECT|INSERT|UPDATE|DELETE)\s+.+\$\{[^}]+\}|(?:SELECT|INSERT|UPDATE|DELETE)\s+["']\s*\+/i,
    recommendation: 'Use parameterized queries or prepared statements instead of string interpolation.'
  },
  {
    ruleId: 'SEC-004',
    severity: 'HIGH',
    title: 'TLS verification or security check disabled',
    description: 'Diff disables SSL/TLS certificate validation or sets insecure bypass flags.',
    pattern: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0|verify\s*=\s*False/i,
    recommendation: 'Keep TLS verification enabled in all environments and configure proper CA certificates.'
  },
  {
    ruleId: 'SEC-005',
    severity: 'MEDIUM',
    title: 'Unsafe HTML injection sink',
    description: 'Direct DOM HTML injection (dangerouslySetInnerHTML / innerHTML) can cause XSS if unsanitized.',
    pattern: /dangerouslySetInnerHTML|\.innerHTML\s*=/,
    recommendation: 'Sanitize HTML with a strict allowlist (e.g. DOMPurify) or render structured React components.'
  }
];

/**
 * Runs deterministic security, requirement coverage, regression, and incident triage checks.
 */
export function runDeterministicChecks(
  jira: JiraIssueContext,
  confluenceDocs: ConfluenceDocContext[],
  pr: PullRequestContext | null
): {
  findings: DeterministicFinding[];
  readinessScore: number;
  status: ReadinessStatus;
  checklist: ChecklistItem[];
} {
  const findings: DeterministicFinding[] = [];
  const checklist: ChecklistItem[] = [];
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  // 1. Jira Acceptance Criteria presence check
  if (jira.acceptanceCriteria.length === 0) {
    findings.push({
      id: nextId('FND'),
      ruleId: 'REQ-001',
      category: 'REQUIREMENTS',
      severity: 'MEDIUM',
      title: 'No structured acceptance criteria found in Jira issue',
      description: 'The Jira description lacks checklist items or an Acceptance Criteria section, reducing automated verification accuracy.',
      recommendation: 'Add explicit acceptance criteria bullets or checkboxes to the Jira issue before merging.'
    });
  }

  // 2. Confluence context check
  if (confluenceDocs.length === 0) {
    findings.push({
      id: nextId('FND'),
      ruleId: 'ARCH-001',
      category: jira.isIncident ? 'INCIDENT_TRIAGE' : 'ARCHITECTURE',
      severity: jira.isIncident ? 'HIGH' : 'LOW',
      title: jira.isIncident
        ? 'No linked Confluence runbook or postmortem found for incident'
        : 'No linked Confluence architecture or design doc found',
      description: jira.isIncident
        ? 'Incident issues should link to an operational runbook or mitigation doc for safe triage.'
        : 'Linking a Confluence ADR or spec enables architectural constraint verification.',
      recommendation: jira.isIncident
        ? 'Link the service runbook in Jira or reference its Confluence page ID.'
        : 'Link the relevant Confluence architecture page to verify design constraints.'
    });
  }

  if (jira.isIncident && confluenceDocs.length > 0 && !confluenceDocs.some((d) => d.hasRunbook)) {
    findings.push({
      id: nextId('FND'),
      ruleId: 'INC-001',
      category: 'INCIDENT_TRIAGE',
      severity: 'MEDIUM',
      title: 'Linked Confluence docs do not contain runbook/escalation sections',
      description: 'This issue is classified as an incident/high-severity bug, but linked Confluence pages lack runbook or escalation guidance.',
      recommendation: 'Verify on-call escalation and mitigation steps before deploying a hotfix.'
    });
  }

  if (!pr) {
    findings.push({
      id: nextId('FND'),
      ruleId: 'PR-000',
      category: 'REQUIREMENTS',
      severity: 'HIGH',
      title: 'No pull request or diff attached for verification',
      description: 'Cannot verify code changes against Jira acceptance criteria without a Bitbucket/GitHub PR or unified diff.',
      recommendation: 'Attach a Bitbucket/GitHub PR URL or paste a unified diff to run full code-level checks.'
    });
  } else {
    // 3. Security rules over added lines in non-test files (secrets checked everywhere)
    for (const file of pr.files) {
      for (const added of file.addedLines) {
        for (const rule of SECURITY_RULES) {
          if (file.isTestFile && rule.ruleId !== 'SEC-001') continue;
          if (rule.pattern.test(added.content)) {
            findings.push({
              id: nextId('FND'),
              ruleId: rule.ruleId,
              category: 'SECURITY',
              severity: rule.severity,
              title: rule.title,
              description: rule.description,
              filePath: file.path,
              lineNumber: added.lineNumber,
              evidence: added.content.trim().slice(0, 120),
              recommendation: rule.recommendation
            });
          }
        }
      }
    }

    // 4. Test coverage presence check
    const nonTestFiles = pr.files.filter((f) => !f.isTestFile);
    const testFiles = pr.files.filter((f) => f.isTestFile);
    if (nonTestFiles.length > 0 && testFiles.length === 0) {
      findings.push({
        id: nextId('FND'),
        ruleId: 'TST-001',
        category: 'TESTING',
        severity: 'HIGH',
        title: 'Production code changed without any test file updates',
        description: `${nonTestFiles.length} non-test file(s) modified (+${pr.totalAdditions}/-${pr.totalDeletions} lines) with 0 test files changed.`,
        recommendation: 'Add unit or integration tests covering the new behavior and edge cases.'
      });
    }

    // 5. Auth / security-sensitive path check
    const authFiles = pr.files.filter((f) => f.isAuthOrSecuritySensitive && !f.isTestFile);
    if (authFiles.length > 0) {
      findings.push({
        id: nextId('FND'),
        ruleId: 'REG-001',
        category: 'SECURITY',
        severity: 'HIGH',
        title: 'Security-sensitive modules modified',
        description: `PR modifies sensitive path(s): ${authFiles.map((f) => f.path).slice(0, 4).join(', ')}.`,
        filePath: authFiles[0]?.path,
        recommendation: 'Require security-focused peer review and verify authentication/authorization boundary tests.'
      });
    }

    // 6. Schema / migration rollback check
    const migrationFiles = pr.files.filter((f) => f.isMigrationOrSchema);
    if (migrationFiles.length > 0) {
      const hasRollbackInDocs = confluenceDocs.some((d) => d.hasRollbackSection);
      const hasRollbackInDiff = pr.files.some((f) =>
        f.addedLines.some((l) => /\b(down|rollback|revert)\b/i.test(l.content))
      );
      if (!hasRollbackInDocs && !hasRollbackInDiff) {
        findings.push({
          id: nextId('FND'),
          ruleId: 'REG-002',
          category: 'REGRESSION',
          severity: 'HIGH',
          title: 'Schema or migration change without documented rollback plan',
          description: `Modified ${migrationFiles.map((f) => f.path).join(', ')}, but no rollback/down migration or Confluence rollback section was detected.`,
          filePath: migrationFiles[0]?.path,
          recommendation: 'Add a reversible down-migration or document the rollback procedure in Confluence.'
        });
      }
    }

    // 7. Blast radius / oversized PR check
    if (pr.totalAdditions + pr.totalDeletions > 600 || pr.files.length > 15) {
      findings.push({
        id: nextId('FND'),
        ruleId: 'REG-003',
        category: 'REGRESSION',
        severity: 'MEDIUM',
        title: 'Large PR blast radius increases regression risk',
        description: `PR touches ${pr.files.length} files (+${pr.totalAdditions}/-${pr.totalDeletions} lines).`,
        recommendation: 'Consider splitting into smaller incremental PRs or adding staged rollout/feature-flag guards.'
      });
    }

    // 8. Acceptance Criteria keyword coverage check against diff
    const diffCorpus = pr.files
      .map((f) => `${f.path}\n${f.addedLines.map((l) => l.content).join('\n')}`)
      .join('\n')
      .toLowerCase();

    for (const ac of jira.acceptanceCriteria) {
      if (ac.checked || ac.keywords.length === 0) continue;
      const matched = ac.keywords.filter((kw) => diffCorpus.includes(kw));
      if (matched.length === 0) {
        findings.push({
          id: nextId('FND'),
          ruleId: 'REQ-002',
          category: 'REQUIREMENTS',
          severity: 'MEDIUM',
          title: `Acceptance criterion ${ac.id} has no clear diff match`,
          description: `Criterion "${ac.text.slice(0, 140)}" keywords (${ac.keywords.slice(0, 4).join(', ')}) were not observed in the PR diff.`,
          recommendation: `Verify with the author that ${ac.id} is implemented or intentionally out of scope for this PR.`
        });
      }
    }
  }

  // Build actionable reviewer checklist from findings + Confluence constraints + AC
  for (const f of findings) {
    checklist.push({
      id: `CHK-${f.ruleId}-${checklist.length + 1}`,
      title: `${f.title}${f.filePath ? ` (${f.filePath}${f.lineNumber ? `:${f.lineNumber}` : ''})` : ''}`,
      category: f.category,
      severity: f.severity,
      sourceRef: f.ruleId,
      completed: false
    });
  }

  for (const doc of confluenceDocs) {
    for (const constraint of doc.constraints.slice(0, 2)) {
      checklist.push({
        id: `CHK-DOC-${doc.id}-${checklist.length + 1}`,
        title: `Verify Confluence constraint (${doc.title}): ${constraint.slice(0, 120)}`,
        category: 'ARCHITECTURE',
        severity: 'MEDIUM',
        sourceRef: `Confluence:${doc.id}`,
        completed: false
      });
    }
  }

  // Deterministic Readiness Score calculation (0 - 100)
  const penalties: Record<'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW', number> = {
    CRITICAL: 35,
    HIGH: 18,
    MEDIUM: 8,
    LOW: 3
  };
  const totalPenalty = findings.reduce((sum, f) => sum + penalties[f.severity], 0);
  const readinessScore = Math.max(0, Math.min(100, 100 - totalPenalty));

  const hasCritical = findings.some((f) => f.severity === 'CRITICAL');
  const status: ReadinessStatus = hasCritical || readinessScore < 50
    ? 'BLOCKED'
    : readinessScore < 80
      ? 'NEEDS_ATTENTION'
      : 'READY';

  return { findings, readinessScore, status, checklist };
}
