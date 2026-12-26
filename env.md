# env.md

## Workspace metadata

- Repository path: `/workspace`
- Repository URL: `https://github.com/ktlim86/tokenpulse`
- Created date: 2026-12-26
- Last verified date: 2026-12-26

## Language and exact runtime versions

- Primary language: TypeScript
- Exact runtime version: Node.js v22.24.0 (measured with `node -v` on 2026-12-26)
- Additional runtimes:
  - npm 10.9.9 (measured with `npm -v` on 2026-12-26)
  - TypeScript 6.0.3 (measured with `npx tsc --version` on 2026-12-26). npm `latest` was 7.1.2 on the same day; that version is outside `typescript-eslint` 8.77.0 peer range `>=4.8.4 <6.1.0`, so 6.0.3 is pinned.
  - Python 3.12.3 (measured with `python3 --version` on 2026-12-26) for the engineering guardrail script only
  - ESLint 10.17.0, Prettier 3.10.3, Vitest 5.1.2, knip 6.58.0, jscpd 5.4.4, Playwright 1.66.1 (measured with each tool's `--version` on 2026-12-26)

## Environment manager and package or build backend

- Environment manager: `nvm` is present on this sandbox (`/home/ubuntu/.nvm`); activation is not required because Node.js v22.24.0 is already on `PATH`
- Exact activation command: none (Node.js is already active)
- Package or build tool: `npm`
- Lockfile path: `package-lock.json`
- Exact install command: `npm ci`
- Exact build command: `npx tsc --noEmit` (declaration emit is configured; init does not ship a compiled `dist/` artifact)

## Testing frameworks

### Unit tests

- Unit test framework: `vitest`
- Exact unit test command: `npm run test:unit`

### Integration tests

- Integration test framework: `vitest`
- Exact integration test command: `npm run test:integration`

### End-to-end tests

- End-to-end (E2E) test framework: Playwright (no specs exist yet; command exits 0 with `--pass-with-no-tests`)
- Exact E2E test command: `npm run test:e2e`

### User interface tests

- Repository has a web, mobile, or desktop user interface: `no` during init. The locked spec adds a local web dashboard in the later `build` playbook.
- User interface (UI) test runner: Playwright (`@playwright/test` 1.66.1)
- Exact UI test command: `npx playwright test`
- Three-run repeat stability command: `npx playwright test --repeat-each=3`

## Code quality, linting, and mechanical guardrails

- Linter: ESLint 10.17.0 with `js.configs.recommended` and `typescript-eslint` `strictTypeChecked`
- Formatter: Prettier 3.10.3
- Static type-checker: TypeScript 6.0.3 (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)
- Linter config file path: `eslint.config.js`
- Formatter config file path: `.prettierrc.json`
- Type-checker config file path: `tsconfig.json`
- Strict complexity, length, dead-code, and duplicate-code rules recorded in: `eslint.config.js` (complexity 10, max 400 lines per file, max 40 lines per function, no empty catch, ban `@ts-comment`), `knip.json` (`@libsql/client` and `zod` are imported by Sprint 0; `@modelcontextprotocol/sdk` and `tsx` stay ignored until later sprints import them), and `jscpd` via `npx jscpd src`
- Mechanical engineering guardrail command: `python3 scripts/check_engineering_guardrails.py`
- Pre-commit hook status: `.pre-commit-config.yaml` is committed. `pre-commit install` was not run in this sandbox because the `pre-commit` binary is not installed. Continuous integration remains the unbypassable gate.
- Continuous integration (CI) workflow status: `.github/workflows/ci.yml` is committed
- CI checks that run: `lint-and-types` (`eslint`, `prettier --check`, `tsc --noEmit`, `knip`, `jscpd`), `guardrails-and-tests` (guardrail script, refactor gate on `refactor/` branches, unit tests, integration tests), `security` (CodeQL `javascript-typescript`, gitleaks, `npm audit --omit=dev`), `pull-request-size` (warns above 800 changed lines), `ui-tests` (Playwright `--repeat-each=3` when `tests/e2e` specs exist)

## Target / runtime platform

- Exact deployment or compute platform: local Node.js process on the developer machine, plus optional Turso Cloud for shared Grok Bot / Cloud Agent metrics. Dashboard binds to `127.0.0.1` only.

## Agentic tools and Execution Adapter

### Installed agentic tools and integrations

- Coding agents: Grok Build Cloud Agent (this run)
- Model Context Protocol (MCP) servers: none installed in the TokenPulse package yet; the locked spec adds a TokenPulse MCP server in `build`
- Command-line interface (CLI) agents: none installed in this workspace
- Skills or plugins available in the workspace: `delusion-engineer` playbooks from the agent-stack plugin cache
- If none are installed, write `none` on each line above. Not applicable; the lines above are filled.

### Execution Adapter

- Host capability level: Grok Bot + Grok Build Cloud Agent with Git branches and sandbox shell
- Coding path: `delegate-coding-cursor`
- Parallel build path: separate feature branches or git worktrees per Feature Map sprint
- Run and test path: `npm run check`

## Secrets hygiene

- `.gitignore` status: present before init. Init appended `.tokenpulse/`, `playwright-report/`, `test-results/`, and `dist/`. Existing ignore rules for `.env` and `.env.*` were kept. `LICENSE` was not modified.
- Secret environment variable names only (never values): `TOKENPULSE_DB_URL`, `TOKENPULSE_DB_AUTH_TOKEN`

## Data Engineering and Governance Stack

not applicable

## Legend

- **CI:** continuous integration, automated checks that run when code changes.
- **CLI:** command-line interface, a command a human or an agent can run with explicit arguments.
- **E2E:** end-to-end, a check of a full user or caller path on the real artifact.
- **MCP:** Model Context Protocol, a standard way for an agent to call external tools.
- **UI:** user interface, the screens a person uses.
