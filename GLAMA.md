# Glama build configuration

Glama does not use the repository `Dockerfile`. It generates its own image from
the admin form at:

`https://glama.ai/mcp/servers/OrderlyNetwork/trading-mcp/admin/dockerfile`

Use the values below. They install the CLI (so public market-data tools return
live data during inspection) and build the server from source. Without the CLI
the server still lists the full bundled schema, so the tool surface is never
reduced to `orderly_status`.

Do not reuse the `OrderlyNetwork/orderly-mcp` Dockerfile that runs
`dist/cli/index.js`; that is the documentation/SDK server. This listing is
`OrderlyNetwork/trading-mcp` and runs `dist/index.js`.

## Documentation and safety

- [AI agents overview](https://orderly.network/docs/ai-agents/overview) and
  [Orderly Trading MCP docs](https://orderly.network/docs/ai-agents/trading-mcp) —
  choose the right Orderly surface and read the install, client and safety
  reference.
- [Onboarding runbook (`skill.md`)](https://orderly.network/skill.md) — a
  one-time platform and setup read for agents.
- **Hosted read-only reference MCP:** <https://mcp.orderly.network/> — docs,
  API/SDK lookup and keyless read-only market data over Streamable HTTP (no
  auth, no install). It is not this trading server.

The Glama inspection container has no keychain entries, so only public
read-only calls succeed. When run locally with credentials, this server can
mutate accounts: start with `ORDERLY_MCP_READ_ONLY=1` and
`ORDERLY_MCP_NETWORK=testnet`, preview supported mutations with `dry_run: true`,
and require explicit user approval before mainnet mutations. Mutations are
fail-closed to a reviewed allowlist and profiles; see the docs and README for
details.

## Form values

| Field | Value |
| --- | --- |
| Base image | `debian:trixie-slim` (default) |
| Node.js version | default |
| Python version | default (unused) |
| Build steps | see JSON below |
| CMD arguments | `["node","dist/index.js"]` |
| Pinned commit SHA | the commit of the release you want inspected |
| Environment variables schema | default |
| Placeholder parameters | `{}` |

Build steps:

```json
[
  "apt-get update && apt-get install -y --no-install-recommends ca-certificates curl",
  "npm install -g pnpm@12.18.0",
  "curl -fsSL https://orderly.network/cli.sh -o /tmp/orderly-install.sh && ORDERLY_VERSION=v2.2.4 sh /tmp/orderly-install.sh",
  "ln -sf /root/.local/bin/orderly /usr/local/bin/orderly",
  "pnpm install --frozen-lockfile --ignore-scripts",
  "pnpm build"
]
```

The first step is only a safety net: `debian:trixie-slim` has no `curl`, and
the CLI installer needs it. The generated CMD becomes
`mcp-proxy -- node dist/index.js`. Do not add `--sse`: Glama wraps the stdio
server itself.

## Claim the listing

The repository belongs to the `OrderlyNetwork` organization, so Glama requires
`glama.json` at the repository root on the GitHub default branch. The claim flow
reads `master`, not a tag: if the file is only on GitLab, claiming fails without
a useful error. Once `mirror_github_branch` has pushed `main` to `master`, click
**Claim**, sign in with a GitHub account listed in `glama.json`, and the admin
pages appear.

### Fallback: published npm package

If the source build is not usable (for example, the pinned commit is not on the
GitHub default branch yet), build from npm instead:

```json
[
  "curl -fsSL https://orderly.network/cli.sh -o /tmp/orderly-install.sh && ORDERLY_VERSION=v2.2.4 sh /tmp/orderly-install.sh",
  "ln -sf /root/.local/bin/orderly /usr/local/bin/orderly",
  "npm install -g @orderly.network/trading-mcp@<version>"
]
```

Use CMD arguments `["orderly-trading-mcp"]` and leave **Pinned commit SHA**
empty. Replace `<version>` with the release that contains the bundled schema.

## Why pin the SHA

Glama clones `github.com/OrderlyNetwork/trading-mcp`. `mirror_github_branch`
keeps its `master` branch at the latest GitLab `main` commit, and
`mirror_github_tag` mirrors release tags. After publishing a release:

1. Get the release commit with `git rev-parse vX.Y.Z^{commit}`.
2. Put that SHA in **Pinned commit SHA**.
3. Click **Deploy**, then **Make Release**.

If the build log checks out an old commit, the inspection runs old code and will
again report only `orderly_status`.

## What the inspection should show

- `orderly_status` lists `Selected CLI: /root/.local/bin/orderly (v2.2.4)`.
- `tools/list` returns 20 core tools: the 12 trading tools, the 3 wallet
  onboarding tools (`wallet_create`, `wallet_register`, `wallet_add_key`),
  `leverage_get`, `orderly_commands`, `orderly_read`, `orderly_run`, and
  `orderly_status`.
- `market_price` and `symbols` return live testnet data.
- Authenticated calls (`positions_list`, `account_balance`) fail with
  "No accounts found" because the inspection container has no keychain entries.
  That is expected; trading cannot work without credentials.
