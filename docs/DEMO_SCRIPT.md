# ContextGuard AI — 2-Minute Devpost Demo Script

**Target Duration:** ~1:55 (well under Codegeist 2026's 5-minute limit)

---

### [0:00 – 0:20] The Problem & Hook
- **Visual:** Split screen showing a Jira Story (`PAY-42`), a Confluence Architecture ADR, and a Bitbucket/GitHub PR.
- **Narration:** "When a pull request is ready for review, the *why* is in Jira, the *rules* are in Confluence, and the *code* is in Bitbucket or GitHub. Reviewers rarely have time to cross-check all three—so missing acceptance criteria, unreviewed migrations, and leaked secrets slip through. Meet **ContextGuard AI**, an Atlassian Forge app that unifies Jira, Confluence, Bitbucket, and Rovo into one automated readiness gate."

### [0:20 – 0:50] Jira Issue Panel: Instant Cross-Product Context
- **Visual:** Open Jira issue `PAY-42` ("Enforce webhook signature verification"). Expand the **ContextGuard AI** UI Kit 2 panel.
- **Narration:** "Right inside Jira, ContextGuard automatically parses Acceptance Criteria from the issue description, discovers linked Confluence architecture docs, and inspects the attached PR diff."
- **Action:** Paste a PR URL (or sample unified diff containing a hardcoded API key and no test files) and click **Run ContextGuard Check**.
- **Visual:** Panel updates to `BLOCKED` (Score `37/100`), highlighting `SEC-001` (hardcoded secret), `TST-001` (no test files), and `REG-001` (security-sensitive path).

### [0:50 – 1:20] Fixing & Re-Checking + Reviewer Checklist
- **Visual:** Paste the cleaned-up diff (secret removed, unit test added in `tests/webhook/signature.test.ts`) and click **Run ContextGuard Check**.
- **Narration:** "Once the author removes the secret and adds unit tests, ContextGuard's deterministic rule engine and schema-validated AI reviewer re-evaluate the PR—jumping the score to `100/100 READY`. Reviewers can check off Confluence architectural constraints directly in the persisted Forge KVS checklist."

### [1:20 – 1:45] Bitbucket Merge Check & Rovo Incident Triage
- **Visual:** Show the Bitbucket PR merge check status and open **Atlassian Rovo** (`ContextGuard Reviewer`), asking: *"Triage incident context for INC-99"*.
- **Narration:** "At merge time, our `bitbucket:mergeCheck` module enforces the same guardrails automatically. And during production incidents, our Rovo Agent correlates Jira incident severity with Confluence runbooks and rollback gaps in seconds."

### [1:45 – 2:00] Closing
- **Visual:** Architecture slide + GitHub repo URL.
- **Narration:** "Built 100% on Atlassian Forge with TypeScript, UI Kit 2, Forge KVS, and strict Zod validation. ContextGuard AI: build with context, ship with confidence."
