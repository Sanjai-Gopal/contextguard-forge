# ContextGuard AI — PR Readiness & Incident Triage for Atlassian Forge

> **Codegeist 2026: Build with context. Ship with confidence.**
> Track: **Apps for Software Teams**

ContextGuard AI is an open-source, cross-product **Atlassian Forge** application that connects **Jira**, **Confluence**, **Bitbucket Cloud** (plus **GitHub** PRs), and **Atlassian Rovo** into a single engineering readiness gate. It evaluates pull request diffs against Jira acceptance criteria and Confluence architecture/runbook constraints to flag missing requirements, security/regression risks, and incident triage gaps before code merges.

---

## Why ContextGuard AI?

Modern engineering context is fragmented across three places:
- **Jira** holds the acceptance criteria, priority, and incident severity.
- **Confluence** holds architecture decision records (ADRs), security constraints, and on-call runbooks.
- **Bitbucket / GitHub** holds the actual code diff.

Reviewers miss subtle requirement gaps, unverified migrations, or security regressions because nobody manually cross-references all three systems on every PR. **ContextGuard AI** automates that cross-product verification natively inside Atlassian Forge.

---

## Architecture

```mermaid
flowchart LR
    subgraph Atlassian["Atlassian Cloud (Forge Platform - nodejs22.x)"]
        JIP["Jira Issue Panel<br/>(UI Kit 2 / @forge/react)"]
        BMC["Bitbucket Merge Check<br/>(bitbucket:mergeCheck)"]
        ROVO["Rovo Agent & Actions<br/>(rovo:agent)"]
        RES["Forge Backend Resolvers<br/>& Handlers (src/index.ts)"]
        KVS[("@forge/kvs<br/>Encrypted App Storage")]
    end

    subgraph Core["ContextGuard Engine"]
        VAL["Zod Input Validators<br/>& Query Sanitizer"]
        JIRA_SVC["Jira Context Service<br/>(ADF AC & Remote Links)"]
        CONF_SVC["Confluence Service<br/>(CQL & Constraint Parser)"]
        DIFF_SVC["PR Diff Service<br/>(Bitbucket / GitHub / Unified Diff)"]
        RULES["Deterministic Rule Engine<br/>(Security, Tests, Migrations, AC)"]
        AI["Context-Aware AI Reviewer<br/>(BYO-LLM + Deterministic Fallback)"]
    end

    JIP -->|invoke| RES
    BMC --> RES
    ROVO --> RES
    RES --> VAL --> JIRA_SVC & CONF_SVC & DIFF_SVC
    JIRA_SVC & CONF_SVC & DIFF_SVC --> RULES --> AI
    RES <--> KVS
```

---

## Core Capabilities

1. **Cross-Product Context Graph**
   - **Jira (`jira:issuePanel`)**: Parses Atlassian Document Format (ADF) descriptions, task checklists, remote links, linked issues, and incident/severity classification.
   - **Confluence**: Discovers linked pages and searches via sanitized CQL for ADRs, security requirements, runbooks, and rollback sections.
   - **Bitbucket (`bitbucket:mergeCheck`) & GitHub**: Fetches PR metadata and unified diffs, classifying test files, schema/migrations, and auth/security-sensitive modules.
   - **Atlassian Rovo (`rovo:agent`)**: Exposes `ContextGuard Reviewer` with `analyze-pr-readiness` and `triage-incident-context` actions.

2. **Deterministic Rule Engine (`src/services/ruleEngine.ts`)**
   - `SEC-001` – `SEC-005`: Hardcoded secrets/API tokens, `eval`/`new Function`, SQL string interpolation, disabled TLS verification, unsafe HTML sinks.
   - `TST-001`: Flags production code changes with zero test file updates.
   - `REG-001` – `REG-003`: Security-sensitive path changes, schema/migrations missing rollback plans, and oversized PR blast radius.
   - `REQ-001` – `REQ-002`: Missing Jira acceptance criteria and unverified AC keyword coverage in diffs.
   - `ARCH-001` & `INC-001`: Missing Confluence ADRs or incident runbooks/escalation sections.
   - Computes a deterministic **Readiness Score (0–100)** and status (`READY`, `NEEDS_ATTENTION`, `BLOCKED`).

3. **Context-Aware AI Review (`src/services/aiReviewer.ts`)**
   - Supports optional Bring-Your-Own-LLM (`AI_PROVIDER=openai|gemini`, `AI_API_KEY`, `AI_MODEL`) configured via **Forge encrypted environment variables** (zero hardcoded secrets).
   - Validates all LLM JSON responses with `zod` (`AIReviewSummarySchema`).
   - Automatically falls back to `deterministic-fallback` synthesis when no external API key is configured, ensuring zero-config evaluation for judges and air-gapped teams.

4. **Interactive Reviewer Checklist (`@forge/kvs`)**
   - Generates prioritized action items from findings and Confluence constraints and persists completion state per Jira issue in Forge KVS.

---

## Project Structure

```text
├── manifest.yml                 # Forge modules (jira:issuePanel, bitbucket:mergeCheck, rovo:agent, action)
├── package.json                 # Dependencies & verification scripts
├── tsconfig.json                # Strict TypeScript configuration
├── eslint.config.mjs            # ESLint flat config (zero explicit any)
├── vitest.config.ts             # Vitest unit test configuration
├── docs/
│   └── DEMO_SCRIPT.md           # 2-minute Devpost video walkthrough script
├── src/
│   ├── index.ts                 # Forge resolver, mergeCheckHandler, and Rovo action handlers
│   ├── frontend/index.tsx       # UI Kit 2 (@forge/react) Jira Issue Panel
│   ├── types/index.ts           # Domain types & Zod schemas
│   ├── validators/input.ts      # Strict input validation, URL allowlist & CQL sanitization
│   └── services/
│       ├── jiraService.ts       # Jira REST API v3 + ADF acceptance criteria parser
│       ├── confluenceService.ts # Confluence v2 + CQL doc & constraint extractor
│       ├── diffService.ts       # Bitbucket/GitHub PR fetcher & unified diff parser
│       ├── ruleEngine.ts        # Deterministic security, regression, AC & incident checks
│       ├── aiReviewer.ts        # Zod-validated AI summary + deterministic fallback
│       ├── checklistService.ts  # Forge KVS persistence
│       └── guardService.ts      # End-to-end context orchestration
└── tests/                       # Vitest unit & integration test suites
```

---

## Local Verification (Typecheck, Lint, Unit Tests)

```bash
npm install --legacy-peer-deps
npm run typecheck
npm run lint
npm test
```

---

## Atlassian Forge Setup & Deployment

### Prerequisites
- Node.js 22.x (matches `nodejs22.x` in `manifest.yml`)
- Atlassian Forge CLI (`npm install -g @forge/cli`)
- An Atlassian Cloud developer site (Jira, Confluence, and Bitbucket Cloud)

### Steps
1. **Authenticate & Register the App**
   ```bash
   forge login
   forge register
   ```
   *(This updates the placeholder `app.id` in `manifest.yml` with your registered Forge App ARI.)*

2. **Optional: Configure Encrypted AI Provider Variables**
   ContextGuard works out-of-the-box in `deterministic-fallback` mode with zero API keys. To enable external LLM synthesis:
   ```bash
   forge variables set AI_PROVIDER openai
   forge variables set AI_MODEL gpt-4o-mini
   forge variables set --encrypt AI_API_KEY your-api-key
   ```
   For private GitHub PRs, optionally set:
   ```bash
   forge variables set --encrypt GITHUB_TOKEN your-github-pat
   ```

3. **Lint, Deploy & Install**
   ```bash
   forge lint
   forge deploy
   forge install --product jira
   forge install --product confluence
   forge install --product bitbucket
   ```

4. **Enable Bitbucket Custom Merge Check**
   In your Bitbucket Cloud repository/workspace settings, enable **ContextGuard PR Readiness Check** under Custom Merge Checks.

---

## 2-Minute Demo Script

See [docs/DEMO_SCRIPT.md](./docs/DEMO_SCRIPT.md) for the complete timed 2-minute Devpost video script covering:
1. Jira Issue Panel (`PAY-42`) with linked Confluence ADR & Acceptance Criteria
2. Flagging a risky PR diff (`SEC-001` hardcoded secret + `TST-001` missing tests -> `BLOCKED`)
3. Fixing the PR and watching the Readiness Score jump to `100/100 (READY)`
4. Bitbucket Merge Check & Rovo Agent (`ContextGuard Reviewer`) incident triage demo

---

## License

MIT — Built for **Codegeist 2026**.
