#!/usr/bin/env node

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConfigError, loadConfig, type ServerConfig } from './config.js';
import { flattenCommands } from './cli/schema.js';
import { locateCli } from './cli/locate.js';
import { runDoctor } from './doctor.js';
import { runSetup } from './setup.js';
import { createMcpServer } from './server.js';
import { effectiveSchema, type ServerContext } from './context.js';
import { buildToolRegistry } from './tools/registry.js';
import { APP_VERSION } from './version.js';

// Piping output (e.g. `doctor | head`) closes stdout early.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

function printHelp(): void {
  process.stdout.write(
    [
      `orderly-trading-mcp ${APP_VERSION}`,
      '',
      'Usage: orderly-trading-mcp [command]',
      '',
      'Commands:',
      '  (none)    Start the MCP server over stdio',
      '  doctor    Check CLI discovery, configuration and stored accounts',
      '  setup     Import an existing wallet in this terminal (interactive)',
      '  schema    Print the effective CLI schema as JSON (installed or bundled)',
      '  tools     Print the tools this configuration registers',
      '  --version Print the version',
      '  --help    Print this help',
      '',
    ].join('\n')
  );
}

async function printTools(config: ServerConfig): Promise<number> {
  const discovery = await locateCli();
  const effective = effectiveSchema(discovery);
  if (!effective) {
    process.stderr.write(`${discovery.error ?? 'No orderly CLI found.'}\n`);
    return 1;
  }
  const commands = flattenCommands(effective.schema);
  const registry = buildToolRegistry(commands, config);
  const mutatesByName = new Map(
    registry.generated.map(
      (entry) => [entry.tool.name, entry.command.mutates] as const
    )
  );
  const allTools = registry.tools.map((tool) => ({
    name: tool.name,
    mutates: mutatesByName.get(tool.name) ?? false,
    title: tool.title,
  }));
  const payload = {
    profile: config.profile,
    readOnly: config.readOnly,
    cliAvailable: discovery.location !== null,
    schemaSource: effective.source,
    schemaVersion: effective.schema.version,
    count: allTools.length,
    tools: allTools,
  };
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  return 0;
}

async function main(): Promise<number> {
  const command = process.argv[2];

  if (command === '--version' || command === '-v' || command === 'version') {
    process.stdout.write(`${APP_VERSION}\n`);
    return 0;
  }
  if (command === '--help' || command === '-h' || command === 'help') {
    printHelp();
    return 0;
  }
  if (command === 'doctor') {
    return runDoctor();
  }
  if (command === 'setup') {
    return runSetup(process.argv.slice(3));
  }

  let config: ServerConfig;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`Configuration error: ${error.message}\n`);
      return 2;
    }
    throw error;
  }

  if (command === 'tools') {
    return printTools(config);
  }

  if (command === 'schema') {
    const discovery = await locateCli();
    const effective = effectiveSchema(discovery);
    if (!effective) {
      process.stderr.write(`${discovery.error ?? 'No orderly CLI found.'}\n`);
      return 1;
    }
    if (!discovery.location) {
      process.stderr.write(
        `No compatible CLI found; printing the bundled orderly v${effective.schema.version} schema.\n`
      );
    }
    process.stdout.write(`${JSON.stringify(effective.schema, null, 2)}\n`);
    return 0;
  }

  if (command !== undefined && command.length > 0) {
    process.stderr.write(`Unknown command: ${command}\n\n`);
    printHelp();
    return 2;
  }

  const discovery = await locateCli();
  const effective = effectiveSchema(discovery);
  if (!discovery.location) {
    const fallback = effective
      ? `Starting with the bundled orderly v${effective.schema.version} schema: tools are listed but cannot execute until the CLI is installed.`
      : 'Starting anyway; only orderly_status will be available.';
    process.stderr.write(
      `${discovery.error ?? 'No compatible orderly CLI found.'}\n\n${fallback}\n`
    );
  }
  const commands = effective ? flattenCommands(effective.schema) : [];
  const ctx: ServerContext = {
    discovery,
    config,
    commands,
    schemaSource: effective?.source ?? null,
  };
  const server = createMcpServer(ctx);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  if (config.debug) {
    const toolCount = buildToolRegistry(commands, config).tools.length;
    process.stderr.write(
      `[orderly-trading-mcp] ready: profile=${config.profile} tools=${toolCount} schema=${effective?.source ?? 'none'} cli=${discovery.location?.bin ?? 'none'}\n`
    );
  }

  const shutdown = (): void => {
    void server.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // The transport keeps the process alive while the client is connected.
  return -1;
}

main()
  .then((code) => {
    if (code >= 0) process.exitCode = code;
  })
  .catch((error) => {
    process.stderr.write(
      `Fatal error: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  });
