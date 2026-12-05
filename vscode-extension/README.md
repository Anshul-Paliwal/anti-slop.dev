# Anti-Slop VS Code Extension

Deterministic SWC AST code quality analyzer and optional BYOK Gemini refactoring assistant for VS Code.

## Features

- **Offline Deterministic AST Analysis**: Runs `@anti-slop/npm-package` locally using `@swc/core` with zero API calls (`Fast Local AST Scan (Offline)`), detecting artifact, logic, security, React, Tailwind CSS, and import issues along with a 0-100 Slop Index. Falls back to lightweight regex checks for non-JS/TS files or isolated workspaces without `@swc/core`.
- **Deterministic Quick Fixes**: Automatically removes or repairs safe deterministic findings (`Fix Deterministic Issues (0 AI calls)`) and provides inline Quick Fix code actions in TypeScript/JavaScript editors.
- **BYOK Gemini Semantic Scans & Verified Refactoring**:
  - Uses `@google/genai` with a user-supplied Gemini API key stored in VS Code `SecretStorage` (never written to plain-text settings).
  - Supports single-request unified scans (`Quick Slop Scan (Free Tier Unified)`) to conserve Gemini Free Tier RPM quota, plus model-specific skill scans and adaptive rate-limit fallback.
  - Validates AI-suggested refactors (`Verified AI Refactor Preview`) with the deterministic SWC AST analyzer before opening a diff view.
- **Inline Diagnostics & Sidebar Views**: Surfaces findings in the VS Code Problems panel, editor squiggles, Activity Bar tree views (**Analysis Results** and **Pipelines**), and an interactive HTML report webview.

## Getting Started

### 1. Build from Source

From the monorepo root:

```bash
npm install
npm run build
npm run build:vscode
```

Or inside `vscode-extension/`:

```bash
npm run compile
```

### 2. Run Locally (Extension Development Host)

- Open the `anti-slop.dev` repository in VS Code and press `F5` (`Run Anti-Slop Extension` in `.vscode/launch.json`), or
- Launch from a terminal with an isolated profile:

```bash
code --extensionDevelopmentPath=/path/to/anti-slop.dev/vscode-extension --user-data-dir=/tmp/vscode-antislop-dev --new-window /path/to/target-workspace
```

### 3. Package and Install VSIX

```bash
cd vscode-extension
npx @vscode/vsce package
code --install-extension anti-slop-vscode-0.0.1.vsix
```

### 4. Configure Gemini API Key (Optional, for AI Commands)

Offline AST scanning and deterministic fixes work immediately with no key. To enable Gemini commands:

1. Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).
2. Run **Anti-Slop: Configure Gemini API Key**.
3. Choose **Get Free Gemini API Key** (opens Google AI Studio) or **Enter Gemini API Key** to save your key in VS Code `SecretStorage`.
4. Run **Anti-Slop: Test Gemini API Key** to verify connectivity.

## Commands

| Command | Description |
| --- | --- |
| `Anti-Slop: Fast Local AST Scan (Offline)` | Run deterministic SWC AST scan on the active file (0 API calls) |
| `Anti-Slop: Fix Deterministic Issues (0 AI calls)` | Apply deterministic span-based fixes to the active file |
| `Anti-Slop: Verified AI Refactor Preview` | Generate an AST-verified Gemini refactor diff for the active file |
| `Anti-Slop: Quick Slop Scan (Free Tier Unified)` | Single-call unified Gemini scan combined with local AST rules |
| `Anti-Slop: Analyze Current File` | Analyze the active editor document |
| `Anti-Slop: Analyze with All Skills` | Run all individual semantic detection skills on the active file |
| `Anti-Slop: Select Skills and Analyze` | Pick specific detection skills to run |
| `Anti-Slop: Analyze by Category` | Filter semantic scan by category |
| `Anti-Slop: List Available Skills` | Display available detection skills |
| `Anti-Slop: Analyze Entire Workspace` | Scan workspace files with Free Tier rate-limit pacing |
| `Anti-Slop: Show Analysis Report` | Open the HTML analysis dashboard webview |
| `Anti-Slop: Clear Results & Diagnostics` | Reset stored findings and editor diagnostics |
| `Anti-Slop: Create Analysis Pipeline` | Save custom glob-based scan pipelines |
| `Anti-Slop: Configure Gemini API Key` | Manage your Gemini API key in SecretStorage |
| `Anti-Slop: Get Free Gemini API Key (Google AI Studio)` | Open Google AI Studio to create a key |
| `Anti-Slop: Test Gemini API Key` | Validate your stored Gemini API key |

## Configuration

Settings under the `antiSlop` namespace (`File > Preferences > Settings` -> search `Anti-Slop`):

```json
{
  "antiSlop.model": "gemini-3.8-flash",
  "antiSlop.useUnifiedScan": true,
  "antiSlop.enableInlineDiagnostics": true,
  "antiSlop.enableLocalHeuristics": true,
  "antiSlop.analysisThreshold": 0.7,
  "antiSlop.autoAnalyzeOnSave": false
}
```

### Supported Gemini Models

- **Free Tier**: `gemini-3.8-flash` (default), `gemini-4-hydrogen`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3-flash-preview`, `gemini-3.1-flash-lite`
- **Paid Tier**: `gemini-4-carbon`, `gemini-4-argon`, `gemini-4-neon`

### Settings Reference

| Setting | Description | Default |
| --- | --- | --- |
| `antiSlop.geminiApiKey` | Fallback API key setting (prefer `Configure Gemini API Key` for SecretStorage) | `""` |
| `antiSlop.model` | Gemini model ID for semantic analysis and refactoring | `"gemini-3.8-flash"` |
| `antiSlop.useUnifiedScan` | Combine skills into a single request to reduce RPM usage | `true` |
| `antiSlop.analysisThreshold` | Confidence threshold (`0` to `1`) for flagging patterns | `0.7` |
| `antiSlop.enableInlineDiagnostics` | Show findings in the editor and Problems panel | `true` |
| `antiSlop.enableLocalHeuristics` | Run local SWC AST checks alongside or without AI scans | `true` |
| `antiSlop.autoAnalyzeOnSave` | Automatically run offline AST scan on file save | `false` |
| `antiSlop.excludePatterns` | Glob patterns excluded from workspace scans | `["**/node_modules/**", "**/dist/**", "**/build/**", "**/.git/**"]` |

## Development Scripts

```bash
npm run compile   # Bundle src/extension.ts -> dist/extension.js via esbuild
npm run watch     # Rebuild automatically on source changes
npm run package   # Build production bundle
```

## Privacy & Security

- Local AST scans and deterministic fixes execute completely offline with zero external requests.
- API keys entered via **Configure Gemini API Key** are encrypted by VS Code `SecretStorage`.
- When running AI-powered commands, the active file's source is sent directly to the Google Gemini API using your own API key.

## License

MIT
