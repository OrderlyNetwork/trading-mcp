import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ServerConfig } from '../config.js';
import { buildDiscoveryReport } from '../doctor.js';
import type { DiscoveryResult, ToolResult } from '../types.js';
import { textResult } from '../types.js';

export const STATUS_TOOL_NAME = 'orderly_status';

export function statusTool(): Tool {
  return {
    name: STATUS_TOOL_NAME,
    title: 'Orderly CLI status',
    description:
      'Report CLI discovery, the selected binary and version, the schema source, profile, network and account configuration. Call this when a trading tool reports that the orderly CLI is missing, too old, or misconfigured. When no CLI is installed, the other tools are listed from the bundled schema but cannot execute.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: {
      title: 'Orderly CLI status',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  };
}

export function handleStatus(
  discovery: DiscoveryResult,
  config: ServerConfig
): ToolResult {
  return textResult(buildDiscoveryReport(discovery, config));
}
