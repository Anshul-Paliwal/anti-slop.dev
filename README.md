# AntiSlop.dev

> **The Code Quality Infrastructure Layer for AI-Generated Software**

[![npm](https://img.shields.io/badge/npm-v0.1.0-blue?logo=npm)](#quickstart)
[![VS Code](https://img.shields.io/badge/VS%20Code-v0.0.1-blue?logo=visual-studio-code)](#layer-2-developer-ui)
[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-blue)](#cicd-quality-gates)
[![License](https://img.shields.io/badge/license-all%20rights%20reserved-lightgrey)](#license)

AntiSlop.dev prevents AI-generated technical debt from entering production. Sitting between AI coding agents (Cursor, Claude Code, GitHub Copilot) and merge to main, it combines deterministic SWC AST analysis, cross-file clone and architecture boundary enforcement, PR git-diff AI debt attribution with quantified maintenance impact, CI/CD quality gates, and verified auto-remediation.

## Problem Statement & Mission

AI-assisted development makes it possible to move from an idea to a working feature in minutes. That speed can also leave behind duplicated code, insecure defaults, broken or unused imports, and hard-to-review control flow.

We call this **AI slop**: redundant, insecure, convoluted, or unfinished code patterns that accumulate when coding agents generate and revise code rapidly. AI slop is defined not by authorship, but by the maintenance, security, and review burden the resulting code creates.

GitClear's analysis of 211 million lines of code reported that the share of refactored code fell from approximately 25% in 2021 to less than 10% in 2024, while code clones grew eightfold. AntiSlop.dev keeps quality feedback inside the coding and PR loop with deterministic AST rules, fast local scans, and automated verification.

## Slop Detection Taxonomy

| Category | Rule IDs | Detection Focus |
| --- | --- | --- |
| **Artifact slop** | `ARTIFACT-001` to `ARTIFACT-006` | `console.*` calls, `debugger` statements, AI placeholder stubs (`YOUR_API_KEY_HERE`, `TODO: Implement`), broken/undeclared imports, structural cross-file AST clones, unused imports |
| **Logic slop** | `LOGIC-001` to `LOGIC-005` | Nested ternaries, empty `catch` blocks, unreachable statements, high cyclomatic complexity functions, narrator comments |
| **Security slop** | `SECURITY-001` to `SECURITY-004` | Hardcoded secrets and high-entropy strings, `eval()`/`new Function()`/string timers, DOM XSS sinks (`dangerouslySetInnerHTML`, `innerHTML`), interpolated `exec`/SQL and `Math.random()` |
| **Tailwind / CSS slop** | `TAILWIND-001`, `TAILWIND-002` | Conflicting utility classes (such as `flex` + `inline-block`), duplicate utility classes |
| **Component slop** | `REACT-001` to `REACT-004` | Inline object/array literals in JSX props, missing `.map()` `key`, array index as `key`, `useEffect` state setter without dependency array |
| **Architecture slop** | `ARCH-001`, `ARCH-002` | Circular module dependencies, layer boundary import violations configured in `.antislop.json` |

Every finding carries a stable rule ID, category, severity, source location, explanation, and remediation suggestion. Automated fixes are deterministic or diff-verified proposals, not a substitute for security review.

## Monorepo File Directory Layout

```text
anti-slop.dev/
├── .antislop.json                      # Quality gate thresholds, architecture boundaries, verifyCommands
├── .github/workflows/antislop.yml      # GitHub Actions PR gate and SARIF upload workflow
├── .gitignore
├── package.json                        # Monorepo root workspace configuration
├── package-lock.json
├── README.md
├── frontend/                           # Layer 4: Next.js App Router dashboard & /api/scans ingestion
│   └── src/app/api/scans/route.ts      # REST endpoint for CLI/CI scan uploads and dashboard aggregation
├── packages/                           # Layer 1: core static-analysis workspace
│   ├── npm-package/                    # antislop CLI, SWC parser, rules, cross-file analysis, autofix, reporters
│   │   ├── src/analysis/               # architecture, clone-detector, gate, git-diff, import-audit, metrics
│   │   ├── src/config/                 # .antislop.json config loader
│   │   ├── src/fixer/                  # span-based deterministic autofix and verification rollback
│   │   ├── src/reporter/               # terminal, markdown, json, sarif, github-pr, upload
│   │   └── tests/                      # Vitest test suites
│   └── shared/                         # Shared TypeScript types, issue contracts, and gate interfaces
└── vscode-extension/                   # Layers 2 and 3: editor UI, AST quick fixes, and Gemini refactoring
    ├── README.md
    └── src/
        ├── extension.ts                # Commands, diagnostics, pipelines, and workspace orchestration
        ├── local-rules.ts              # In-editor SWC AST analysis + regex fallback bridge
        ├── code-actions.ts             # Deterministic Quick Fix code action provider
        ├── gemini-client.ts            # BYOK Gemini client with rate-limit fallback
        ├── models.ts                   # Supported Gemini model capability matrix
        ├── skills/                     # Unified and model-specific semantic detection skills
        ├── tree-provider.ts            # Activity Bar tree views for results and pipelines
        └── webview-templates.ts        # HTML report dashboard webview templates
```

## Architecture Layers Breakdown

AntiSlop.dev keeps static detection independent from presentation, remediation, and dashboard storage so local scans work offline without a cloud account.

### Layer 1: Core Analysis Engine

**Locations:** `packages/npm-package/` and `packages/shared/`

- Parses JavaScript, TypeScript, JSX, and TSX via `@swc/core` across Node.js `worker_threads` (with inline fallback).
- Evaluates deterministic AST rules, cross-file structural clone hashing (normalized subtree SHA-256), import auditing (with `tsconfig.json` `paths` resolution), circular dependencies, and layer boundary checks.
- Scopes findings to `git diff` lines, attributes AI-authored commits via commit trailers/patterns, and estimates maintenance debt hours.
- Applies non-overlapping deterministic `--fix` edits and supports `--verify` rollback using `verifyCommands` from `.antislop.json`.
- Outputs Terminal, Markdown (`<slop-issue>` XML), JSON, SARIF v2.1.0, and sticky GitHub PR comments.

### Layer 2: Developer UI

**Location:** `vscode-extension/`

The VS Code extension runs `@anti-slop/npm-package` locally inside the editor to display inline diagnostics, deterministic Quick Fix code actions, an Activity Bar tree view, and an HTML analysis report webview. See [vscode-extension/README.md](vscode-extension/README.md) for extension commands and setup.

### Layer 3: Agentic Remediation Engine

**Location:** `vscode-extension/`

The optional BYOK Gemini workflow uses `@google/genai` with model-specific and unified detection skills, automatic model fallback on quota limits, and closed-loop AST verification (`Verified AI Refactor Preview`) before presenting a side-by-side diff for developer review.

### Layer 4: Cloud Platform

**Location:** `frontend/`

The Next.js App Router application provides the overview dashboard (`frontend/src/app/dashboard/page.tsx`) and `/api/scans` route (`frontend/src/app/api/scans/route.ts`) to ingest CLI/CI scan telemetry via `--upload`, track Slop Index trends, AI debt attribution, and gate pass rates across projects.

## Detection Stages & Tooling Matrix

| Stage | Step | Tool | Output |
| --- | --- | --- | --- |
| 1 | File discovery | `fast-glob`, `ignore` | Filtered source file list |
| 1 | Parallel scheduling | Node.js `worker_threads` | Concurrent AST analysis batches |
| 2 | JS/TS/JSX/TSX parsing | `@swc/core` | AST with UTF-8 to UTF-16 line/column mapping |
| 3 | Deterministic rules | SWC AST visitors | Issues across artifact, logic, security, React, Tailwind |
| 4 | Cross-file & PR analysis | SHA-256 clone hash, import audit, `git diff` | `ARTIFACT-004`/`005`, `ARCH-001`/`002`, AI attribution, Slop Index (`0-100`) |
| 5 | Deterministic auto-fix | Span-based editor + `verifyCommands` | Applied fixes or automatic rollback on verification failure |
| 5 | Reporting & gates | Terminal, Markdown, JSON, SARIF, GitHub PR | Reports, PR comments, CI pass/fail exit codes |
| Platform | Dashboard & ingestion | Next.js App Router (`/api/scans`) | Live scan telemetry and historical trend tracking |

## CI/CD Quality Gates

Configure thresholds, architecture boundaries, ignore patterns, and post-fix verification commands in `.antislop.json`:

- `gate.maxSlopIndex`, `gate.maxNewErrors`, `gate.maxNewClones`, `gate.maxArchitectureViolations`, `gate.failOnSecurity`, `gate.maxMaintenanceHours`
- `architecture.detectCircularDependencies` and `architecture.boundaries`
- `verifyCommands` (e.g., `npm run build`, `npm test`)

The included workflow at `.github/workflows/antislop.yml` runs on push and pull requests to build the packages, execute unit tests, compile the VS Code extension, enforce `antislop pr` with sticky PR comments, and upload `antislop.sarif` to GitHub Code Scanning.

## Quickstart

### Prerequisites

- Node.js 18 or newer (CI uses Node.js 22)
- npm 9 or newer
- Git for diff-aware PR checks and branch operations

### Develop the Monorepo

```bash
git clone <repository-url>
cd anti-slop.dev
npm install
npm run build
npm test
npm run build:vscode
npm run dev:frontend
```

### CLI Commands

After building (`npm run build`), run the CLI via `node packages/npm-package/dist/cli.js` (or `antislop` when linked):

```bash
# Run local deterministic scan with terminal + markdown output
node packages/npm-package/dist/cli.js scan ./packages --output antislop-report.md

# Emit SARIF v2.1.0 or JSON reports
node packages/npm-package/dist/cli.js scan ./packages --format sarif --output antislop.sarif
node packages/npm-package/dist/cli.js scan ./packages --format json --output antislop.json

# Apply deterministic fixes and verify with .antislop.json verifyCommands (rolls back on failure)
node packages/npm-package/dist/cli.js scan ./src --fix --verify

# Run diff-aware PR analysis and generate GitHub PR markdown comment
node packages/npm-package/dist/cli.js pr . --base origin/master --head HEAD --format github-pr

# Enforce CI/CD quality gates and optionally upload telemetry to local Next.js dashboard
node packages/npm-package/dist/cli.js gate . --upload http://localhost:3000/api/scans --project anti-slop
```

## Privacy & Security Warranties

- **Local by default:** Core AST, clone, import, and architecture scans run locally without uploading source code.
- **Explicit AI boundary:** Gemini semantic analysis and refactor previews in the VS Code extension are opt-in and require a user-configured Gemini API key stored in VS Code `SecretStorage`.
- **Verification before commit:** CLI `--fix --verify` runs configured build/test commands and rolls back edits automatically if verification fails.
- **Credential hygiene:** Store API keys and tokens in environment variables, GitHub Secrets, or VS Code `SecretStorage`. Never commit secrets to the repository.

## License

No license file is currently declared at the repository root. Until an approved `LICENSE` file is added, all rights are reserved. Do not redistribute or use this project as open-source software without the team's written authorization.

## Team Credits & Academic Affiliation

AntiSlop.dev is developed by the Full Stack AI team at the **School of Computer Science, University of Petroleum & Energy Studies (UPES), Dehradun, Uttarakhand**:

| Team member | SAP ID |
| --- | --- |
| Abhinav Singh | 500122529 |
| Sahil Narang | 500119480 |
| Mahi Goyal | 500119139 |
| Anshul Paliwal | 500121850 |

## Contributing

Contributions should preserve the boundaries between engine (`packages/`), editor UI (`vscode-extension/`), and platform (`frontend/`). New rules should include a stable identifier, category, severity, source range, explanation, and focused tests. Do not include real credentials or private source code in issues or pull requests.
