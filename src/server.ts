import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ServerContext } from './context.js';
import { buildToolRegistry } from './tools/registry.js';
import {
  COMMANDS_TOOL,
  LEVERAGE_GET_TOOL,
  READ_TOOL,
  RUN_TOOL,
  executeCommand,
  handleCommands,
  handleLeverageGet,
  handleRead,
  handleRun,
} from './tools/manual.js';
import { STATUS_TOOL_NAME, handleStatus } from './tools/status.js';
import { RESOURCE_DEFINITIONS, readResource } from './resources.js';
import { resolveNetwork } from './network.js';
import { findCommand } from './cli/schema.js';
import { isCommandAllowed } from './policy.js';
import { closestNames } from './suggest.js';
import type { ToolResult } from './types.js';
import { textResult } from './types.js';
import { APP_VERSION } from './version.js';

function asCallToolResult(result: ToolResult): CallToolResult {
  return result as CallToolResult;
}

function expectedToolName(commandPath: string): string {
  return commandPath === 'leverage'
    ? 'leverage_set'
    : commandPath.replace(/-/g, '_');
}

function unknownToolResult(
  name: string,
  tools: Tool[],
  ctx: ServerContext
): ToolResult {
  const command = findCommand(ctx.commands, name);
  if (command && expectedToolName(command.path) === name) {
    const decision = isCommandAllowed(command, ctx.config);
    if (!decision.allowed) {
      return textResult(
        `Tool "${name}" is unavailable: ${decision.reason}`,
        true
      );
    }
    return textResult(
      `Tool "${name}" is not registered in profile "${ctx.config.profile}". Use orderly_run or orderly_read, or change ORDERLY_MCP_PROFILE.`,
      true
    );
  }
  const suggestions = closestNames(
    name,
    tools.map((tool) => tool.name)
  );
  return textResult(
    `Unknown tool "${name}".${
      suggestions.length > 0 ? ` Did you mean: ${suggestions.join(', ')}?` : ''
    }`,
    true
  );
}

function cliUnavailableResult(name: string, ctx: ServerContext): ToolResult {
  const bundled = ctx.discovery.bundledSchema;
  return textResult(
    [
      `Tool "${name}" was not executed: no compatible "orderly" CLI was found.`,
      bundled
        ? `Its definition comes from the bundled orderly v${bundled.version} schema, which is used for discovery only.`
        : null,
      '',
      ctx.discovery.error ?? 'No compatible "orderly" CLI found.',
      '',
      'Call orderly_status for full diagnostics.',
    ]
      .filter((line): line is string => line !== null)
      .join('\n'),
    true
  );
}

function buildInstructions(ctx: ServerContext): string {
  const lines = [
    'Orderly Network trading via the locally installed `orderly` CLI. Private keys live in the OS keychain; this server never sees them and never signs.',
    '',
    '- Call auth_list first when the account ID is unknown.',
    '- Before any mutating call, call it with dry_run=true when supported, show the user the exact request, then repeat with dry_run=false.',
    '- No account yet? Onboard in order: wallet_create (ask the user for EVM or SOL), wallet_register (ask for the broker ID), wallet_add_key. Then use the returned accountId.',
    '- For tasks without a dedicated tool, call orderly_commands then orderly_run. Never guess argument names.',
    '- Symbols are uppercase, e.g. PERP_ETH_USDC. Predict round symbols come from predict_rounds; never construct or reuse one.',
    '- Importing an existing wallet, exporting keys and removing keys are not tools here; the user does those in a terminal with `orderly-trading-mcp setup` or the CLI.',
    '',
    `Profile: ${ctx.config.profile}. Read-only: ${
      ctx.config.readOnly ? 'yes' : 'no'
    }. Network default: ${resolveNetwork(ctx.config, undefined)}.`,
  ];
  if (!ctx.discovery.location) {
    const bundled = ctx.discovery.bundledSchema;
    lines.push(
      '',
      bundled
        ? `No compatible orderly CLI was found. Tool definitions come from the bundled v${bundled.version} schema; nothing can execute until the CLI is installed.`
        : 'The orderly CLI is unavailable.'
    );
    lines.push('', ctx.discovery.error ?? 'The orderly CLI is unavailable.');
  }
  return lines.join('\n');
}

export function createMcpServer(ctx: ServerContext): Server {
  const registry = buildToolRegistry(ctx.commands, ctx.config);
  const toolByName = registry.byName;
  const tools: Tool[] = registry.tools;

  const server = new Server(
    { name: 'orderly-trading-mcp', version: APP_VERSION },
    {
      capabilities: { tools: {}, resources: {} },
      instructions: buildInstructions(ctx),
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

  server.setRequestHandler(
    CallToolRequestSchema,
    async (request): Promise<CallToolResult> => {
      const name = request.params.name;
      const args = (request.params.arguments ?? {}) as Record<string, unknown>;

      try {
        if (name === STATUS_TOOL_NAME) {
          return asCallToolResult(handleStatus(ctx.discovery, ctx.config));
        }
        if (name === COMMANDS_TOOL.name) {
          return asCallToolResult(
            handleCommands(args, ctx.commands, ctx.config)
          );
        }
        if (!ctx.discovery.location) {
          const known =
            toolByName.has(name) ||
            name === RUN_TOOL.name ||
            name === READ_TOOL.name ||
            name === LEVERAGE_GET_TOOL.name;
          return asCallToolResult(
            known
              ? cliUnavailableResult(name, ctx)
              : unknownToolResult(name, tools, ctx)
          );
        }
        if (name === RUN_TOOL.name) {
          return asCallToolResult(
            await handleRun(args, ctx.commands, {
              location: ctx.discovery.location,
              config: ctx.config,
            })
          );
        }
        if (name === READ_TOOL.name) {
          return asCallToolResult(
            await handleRead(args, ctx.commands, {
              location: ctx.discovery.location,
              config: ctx.config,
            })
          );
        }
        if (name === LEVERAGE_GET_TOOL.name) {
          return asCallToolResult(
            await handleLeverageGet(args, ctx.commands, {
              location: ctx.discovery.location,
              config: ctx.config,
            })
          );
        }
        const entry = toolByName.get(name);
        if (!entry) {
          return asCallToolResult(unknownToolResult(name, tools, ctx));
        }
        return asCallToolResult(
          await executeCommand(entry.command, args, {
            location: ctx.discovery.location,
            config: ctx.config,
          })
        );
      } catch (error) {
        return asCallToolResult(
          textResult(
            `Internal error in ${name}: ${
              error instanceof Error ? error.message : String(error)
            }`,
            true
          )
        );
      }
    }
  );

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: RESOURCE_DEFINITIONS,
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const contents = await readResource(request.params.uri, ctx);
    return { contents: contents.contents };
  });

  return server;
}
