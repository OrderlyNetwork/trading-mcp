import type { ServerConfig } from './config.js';
import type { CliSchema, DiscoveryResult, SchemaCommand } from './types.js';

export type SchemaSource = 'cli' | 'bundled';

export interface ServerContext {
  discovery: DiscoveryResult;
  config: ServerConfig;
  commands: SchemaCommand[];
  schemaSource: SchemaSource | null;
}

export interface EffectiveSchema {
  schema: CliSchema;
  source: SchemaSource;
}

/**
 * The schema used for tool discovery. The bundled schema is returned only when
 * no compatible CLI was found; it never implies that the CLI can be executed.
 */
export function effectiveSchema(
  discovery: DiscoveryResult
): EffectiveSchema | null {
  if (discovery.location) {
    return { schema: discovery.location.schema, source: 'cli' };
  }
  if (discovery.bundledSchema) {
    return { schema: discovery.bundledSchema, source: 'bundled' };
  }
  return null;
}
