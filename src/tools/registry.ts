import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ServerConfig } from '../config.js';
import type { SchemaCommand } from '../types.js';
import { buildTools, type GeneratedTool } from './generate.js';
import {
  COMMANDS_TOOL,
  LEVERAGE_GET_TOOL,
  READ_TOOL,
  RUN_TOOL,
} from './manual.js';
import { statusTool } from './status.js';

export interface ToolRegistry {
  tools: Tool[];
  generated: GeneratedTool[];
  byName: Map<string, GeneratedTool>;
}

/**
 * Build one tool surface for both the MCP server and `orderly-trading-mcp
 * tools`, so the advertised list cannot drift between them.
 */
export function buildToolRegistry(
  commands: SchemaCommand[],
  config: ServerConfig
): ToolRegistry {
  const generated = buildTools(commands, config);
  const tools: Tool[] =
    generated.length > 0
      ? [
          ...generated.map((entry) => entry.tool),
          LEVERAGE_GET_TOOL,
          COMMANDS_TOOL,
          READ_TOOL,
          RUN_TOOL,
          statusTool(),
        ]
      : [statusTool()];
  return {
    tools,
    generated,
    byName: new Map(
      generated.map((entry) => [entry.tool.name, entry] as const)
    ),
  };
}
