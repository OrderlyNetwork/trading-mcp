# AGENTS.md - Orderly Trading MCP

TypeScript MCP server that wraps the `orderly` CLI. The CLI is the only thing
that touches keys, signs requests, or talks to the Orderly API. This server is a
schema-driven adapter: discover commands, validate arguments, spawn the CLI.

The CLI binary ships as npm platform packages (`@orderly.network/cli-<os>-<cpu>`)
pinned in `optionalDependencies`, so users install only the MCP. The bundled
schema is generated from that exact version.

## Commands

```sh
pnpm install
pnpm typecheck     # tsc --noEmit (src + tests)
pnpm test          # builds dist/ then runs vitest
pnpm build
pnpm check:pin     # pin, platform packages and bundled schema agree
node dist/index.js doctor
node dist/index.js tools
node dist/index.js schema
node dist/index.js setup   # interactive wallet import (needs a TTY)
```

`ORDERLY_BIN=/path/to/orderly` overrides the bundled binary. The legacy Node CLI
(v1.0.0) and v2.0.0 do not have `orderly schema`; the minimum is v2.0.1, and the
current pin is v2.2.4. A bundled binary is never checked against
`MIN_CLI_VERSION`: `package.json` pins it.

## Architecture

```
src/
├── index.ts              # bin: server (stdio), doctor, setup, tools, schema
├── server.ts             # MCP Server: tools, call dispatch, resources
├── context.ts            # discovery + config + flattened commands
├── config.ts             # env parsing, profiles, limits
├── policy.ts             # fail-closed mutation/read allowlists, secret policies
├── args.ts               # pure `buildArgv` + validation + enum overrides
├── output.ts             # CLI stdout/stderr -> MCP tool result
├── network.ts            # CLI config defaultNetwork + MCP override
├── resources.ts          # orderly://schema|accounts|config|guide
├── doctor.ts             # discovery/config/account diagnostics
├── setup.ts              # interactive wallet import via the CLI (human only)
├── cli/
│   ├── locate.ts         # bundled binary -> PATH discovery + schema validation
│   ├── bundled-cli.ts    # pinned CLI version and platform package map
│   ├── schema.ts         # manifest parsing/flattening/name normalization
│   ├── bundled-schema.ts # generated v2.2.4 schema for discovery without a binary
│   ├── process.ts        # shell-free spawn, timeout, bounded output
│   └── run.ts            # runOrderly wrapper
└── tools/
    ├── generate.ts       # SchemaCommand -> MCP Tool (JSON Schema + annotations)
    ├── metadata.ts       # curated descriptions for core tools
    ├── manual.ts         # orderly_commands, orderly_read, orderly_run, leverage_get
    ├── registry.ts       # one tool surface for the server and `tools` command
    └── status.ts         # orderly_status when the CLI is missing
```

Data flow: `orderly schema` from the bundled binary at startup → flatten commands
→ policy filter → `buildTools` → MCP `ListTools`. Calls go `buildArgv` → `spawn` →
parse stdout → `ToolResult`.

## Invariants (do not break)

1. **Three secret classes, all absolute.** `policy.ts` splits them:
   `SECRET_EXPORT` (`auth-export-key`) prints a private key; `SECRET_INPUT`
   (`wallet-import`, `auth-import`) needs the user to type the secret; both stay
   off the tool surface forever. `LOCAL_ADMIN` (`wallet-remove`,
   `wallet-logout`, `wallet-revoke-key`, `auth-logout`, `auth-cleanup`,
   `broker-create`) administers stored credentials and is denied too. Read-only
   `wallet-list` / `wallet-show` are allowed.
2. **Onboarding is allowed on purpose.** `wallet-create`, `wallet-register` and
   `wallet-add-key` generate their keys inside the CLI process and return only
   addresses and public keys, so they are in `ONBOARDING_MUTATIONS`, available in
   every profile. `wallet-add-key.scope` is clamped to `read,trading` in
   `args.ts` and advertised as an enum; `asset` scope (withdrawals) must be
   rejected, never passed through.
3. **Mutations are allowlisted, not denylisted.** A new mutating CLI command must
   be reviewed and added to `TRADING_MUTATIONS` (or `FULL_ONLY_MUTATIONS`).
   Unknown mutating commands fail closed.
4. **Reads are allowlisted too.** Add reviewed read commands to `READ_COMMANDS`.
   Unknown reads stay hidden unless `ORDERLY_MCP_ALLOW_UNKNOWN_READS=1`.
5. **Never use a shell.** Spawn with an argv array (`spawn`, not `exec`). Account
   IDs and order IDs must never be shell-interpolated.
6. **argv order matters.** `[command, ...flags, '--', ...positionals]`. Flags use
   `--name=value`. Do not put flags before the subcommand.
7. **stdin is closed.** Interactive CLI prompts must fail fast, not hang. The one
   exception is `setup`, which requires a TTY and inherits stdio.
8. **stdout is the MCP protocol channel.** Never `console.log` in server mode.
   Debug output goes to `process.stderr` behind `ORDERLY_MCP_DEBUG`.
9. **`--network` is always passed** with the resolved value. Resolution order:
   per-call `network` → `ORDERLY_MCP_NETWORK` → `~/.orderly-cli/config.json`
   `defaultNetwork` → testnet. `orderly_run` and `orderly_read` accept a
   top-level `network`; do not drop it.
10. **Mutations are serialized** through a queue; do not run two at once.
11. **`orderly_read` must never mutate.** It rejects `mutates: true` commands and
    stays annotated `readOnlyHint: true`; do not route mutations through it.
12. **The bundled schema is discovery-only.** `src/cli/bundled-schema.ts` lets
    clients and registries inspect the tool surface when no binary is available;
    it must never be used to execute a command. It is generated from the pinned
    release; `pnpm check:pin` fails the release when the schema version, the
    `optionalDependencies` pin and `bundled-cli.ts` disagree.

## CLI quirks encoded here

- `order-place.quantity` is optional in the manifest but required by the CLI in
  both forms → `REQUIRED_OVERRIDES`.
- `wallet-register` needs `broker_id` and `address`, `wallet-add-key` needs
  `address`; without them the CLI prompts, and a prompt under MCP would hang →
  `REQUIRED_OVERRIDES`.
- `wallet-add-key.scope` is free-form in the manifest. The MCP exposes
  `read`/`trading` as an enum and rejects anything else in `buildArgv`, because
  `asset` scope can withdraw funds.
- `leverage` is read-only when `value` is omitted and mutating when present →
  split into `leverage_get` (manual read tool) and `leverage_set` (generated).
- `order-place.side` accepts `BID`/`ASK` short forms the manifest does not list.
  They are translated to `side=BUY/SELL, type=MARKET`; never send `order_type` of
  `BID`/`ASK` (the API would create a resting limit order).
- `order-place` requires `type` for BUY/SELL; only BID/ASK may omit it.
- `batch-order-cancel` takes variadic positionals (`numArgs.max > 1`).
- `batch-order-place.orders` accepts a JSON string, path, array or object. A
  single object is wrapped in an array before spawning.
- Commands without a `dry-run` arg must reject `dry_run` with a clear message.
- `auth-list` prints text (not JSON) with exit 0 when no keys are stored.

## Extending

To add a core tool:

1. Add the command path to `CORE_COMMANDS` in `policy.ts`.
2. Add its path to `READ_COMMANDS` if it is read-only.
3. Add a description to `TOOL_METADATA` in `tools/metadata.ts`.
4. Add the command to `test/fixtures/schema.json` and a policy/args test.
5. Update the tool count in `README.md` and the core table.

To add a read-only escape-hatch command, add it to `READ_COMMANDS`; otherwise it
stays hidden.

To support a new CLI release: bump `BUNDLED_CLI_VERSION` in
`src/cli/bundled-cli.ts`, update the six `@orderly.network/cli-*` versions in
`package.json`, regenerate `src/cli/bundled-schema.ts` from that binary, then
run `pnpm check:pin`. Bump `MIN_CLI_VERSION` in `cli/locate.ts` only when an
external `ORDERLY_BIN` genuinely needs a newer CLI.

## Releasing

- GitLab is canonical. `.gitlab-ci.yml` includes the shared
  `orderly-fe/common-ci` npm release template; merge to `main` and run the
  manual `npm_patch_stable` (or `npm_minor_stable`) job. A `verify` job runs
  typecheck, tests, build and pack first.
- The release job bumps `package.json` and, through the `version` lifecycle
  script, every version in `server.json`; commits `Release X.Y.Z`; tags
  `vX.Y.Z`; pushes to GitLab; and publishes to npm. Do not bump or tag
  manually.
- The repo `npm-release` script (`scripts/npm-release.mjs`) authenticates
  `origin` for self-hosted GitLab before delegating to
  `@orderly.network/npm-release`, then pushes the release commit and tag
  explicitly. The shared helper only rewrites remotes for github.com and
  gitlab.com, and swallows a push failure that happens after npm publish.
- `mirror_github_branch` mirrors every `main` push to GitHub `master`, and
  `mirror_github_tag` pushes release tags. `publish-registry.yaml` validates
  `server.json`, waits for npm, then runs `mcp-publisher publish` with GitHub
  OIDC. `.github/workflows/release.yaml` was removed so npm is not published
  twice.
- After a release, update Glama's pinned commit SHA and build steps (see
  `GLAMA.md`). Glama scans the GitHub `master` branch, which the branch mirror
  keeps current.
- Required GitLab CI/CD variables: `PUBLIC_NPM_REGISTRY`, `PUBLIC_NPM_TOKEN`,
  `GIT_USERNAME`, `GIT_TOKEN`, `GITHUB_MIRROR_TOKEN`. Optional:
  `INTERNAL_NPM_REGISTRY`, `INTERNAL_NPM_TOKEN`, `SLACK_WEBHOOK_URL`.
  No Docker image: stdio only.

## CLI dependency

The MCP pins CLI **v2.2.4** (80 commands) and ships its binary as six npm
platform packages. There is no supported-CLI matrix any more: a bundled binary
is always the pinned release, and only an explicit `ORDERLY_BIN` override is
validated against `MIN_CLI_VERSION` (v2.0.1, for developers working against an
unreleased CLI). The CLI itself is under `../cli`; platform packages are packed
by its `scripts/npm-platforms.mjs` and published by its release workflow.

When the pinned platform package is missing (unsupported platform, `--no-optional`,
offline mirror), the MCP falls back to `ORDERLY_BIN`, then `PATH`, then the
bundled schema in discovery-only mode. `doctor` reports which source won.

Only pin a version whose GitHub release actually has assets: check that
`gh release view vX.Y.Z` lists the six archives before bumping.

## Tests

- `test/args.test.ts` — argv construction, enums, variadics, required overrides,
  numeric validation, the BID/ASK market translation and the wallet scope clamp.
- `test/policy.test.ts` — secret classes, onboarding allowlist, fail-closed
  read/mutation allowlists, profiles, read-only.
- `test/config.test.ts` — default account and policy switches.
- `test/output.test.ts` — truncation, partial batch failures and error hints.
- `test/run.test.ts` — spawn, exit codes, timeout, truncation.
- `test/mutex.test.ts` — mutation serialization.
- `test/protocol.test.ts` — real stdio MCP client against the fake CLI.
- `test/schema.test.ts` — conditional JSON Schema constraints for tools.
- `test/args-conditional.test.ts` — conditional argument validation.
- `test/bundled-cli.test.ts` — platform package map, bundled-before-PATH
  resolution, ORDERLY_BIN override, no-install fallback.
- `test/setup.test.ts` — TTY refusal, missing CLI, wallet-import argv.

The fake CLI (`test/fixtures/fake-orderly.mjs`) serves `schema`, echoes argv, and
simulates failures/timeouts via `FAKE_MODE`. `pretest` runs `npm run build` so the
protocol tests exercise `dist/index.js`.
