# Inspection image for Glama and other stdio MCP harnesses.
#
# It installs the pinned CLI release so the trading tools can actually execute
# during inspection, builds this server, and exposes it over SSE through
# mcp-proxy. The npm package resolves the same binary from
# @orderly.network/cli-<os>-<cpu>; this image installs it with the release
# installer because the platform packages are consumed through npm and the image
# copies only package.json/lockfile.
#
# Build: docker build -t orderly-trading-mcp .
# Run:   docker run --rm -it orderly-trading-mcp
FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    ORDERLY_VERSION=v2.2.3 \
    ORDERLY_BIN=/root/.local/bin/orderly

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl tar \
    && curl -fsSL https://deb.nodesource.com/setup_24.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && npm install -g mcp-proxy@6.9.0 pnpm@12.18.0 \
    && node --version \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

# The server lists the bundled schema without the CLI, but installing it lets
# the read-only market-data tools return live data during inspection.
RUN curl -fsSL https://orderly.network/cli.sh -o /tmp/orderly-install.sh \
    && ORDERLY_VERSION="${ORDERLY_VERSION}" sh /tmp/orderly-install.sh \
    && test -x /root/.local/bin/orderly \
    && ln -sf /root/.local/bin/orderly /usr/local/bin/orderly \
    && /root/.local/bin/orderly --version

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build

ENV PATH="/root/.local/bin:/app/node_modules/.bin:${PATH}"

CMD ["mcp-proxy", "--", "node", "dist/index.js"]
