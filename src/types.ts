export interface SchemaArg {
  name: string;
  long: string | null;
  short: string | null;
  valueName: string | null;
  required: boolean;
  takesValue: boolean;
  possibleValues: string[];
  defaultValue: string | null;
  numArgs?: { min: number; max: number } | null;
  help: string | null;
}

export interface SchemaCommand {
  path: string;
  about: string | null;
  longAbout?: string | null;
  mutates: boolean;
  args: SchemaArg[];
  subcommands: SchemaCommand[];
}

export interface CliSchema {
  name: string;
  version: string;
  description: string | null;
  globalArgs: SchemaArg[];
  commands: SchemaCommand[];
}

export type CandidateStatus =
  | 'ok'
  | 'missing'
  | 'not-executable'
  | 'invalid-schema'
  | 'too-old'
  | 'legacy';

export interface CliCandidate {
  path: string;
  status: CandidateStatus;
  version?: string;
  detail: string;
}

export interface CliLocation {
  bin: string;
  version: string;
  schema: CliSchema;
  /**
   * Where the executable came from: an explicit ORDERLY_BIN, the npm platform
   * package this server depends on, or PATH.
   */
  kind: 'env' | 'bundled' | 'path';
}

export interface DiscoveryResult {
  location: CliLocation | null;
  candidates: CliCandidate[];
  error: string | null;
  /**
   * Schema shipped with the MCP, used for tool discovery when no compatible
   * CLI is installed. It never makes the CLI available for execution.
   */
  bundledSchema: CliSchema | null;
}

export interface ToolResult {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

export function textResult(text: string, isError = false): ToolResult {
  return isError
    ? { content: [{ type: 'text', text }], isError: true }
    : { content: [{ type: 'text', text }] };
}
