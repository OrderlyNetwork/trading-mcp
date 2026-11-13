/**
 * The CLI release this MCP pins. The platform packages under
 * `optionalDependencies` carry the matching binaries, and `bundled-schema.ts`
 * is generated from the same version, so the three can never disagree.
 *
 * Keep in sync with `dependencies`/`optionalDependencies` in package.json;
 * `scripts/check-cli-pin.mjs` enforces it (prepublishOnly).
 */
export const BUNDLED_CLI_VERSION = '2.2.3';

/**
 * npm packages that carry a native `orderly` binary, published by the CLI
 * release workflow (`scripts/npm-platforms.mjs` in the CLI repo).
 */
const PLATFORM_PACKAGES: Record<string, string> = {
  'linux-x64': '@orderly.network/cli-linux-x64',
  'linux-arm64': '@orderly.network/cli-linux-arm64',
  'darwin-x64': '@orderly.network/cli-darwin-x64',
  'darwin-arm64': '@orderly.network/cli-darwin-arm64',
  'win32-x64': '@orderly.network/cli-win32-x64',
  'win32-arm64': '@orderly.network/cli-win32-arm64',
};

/** npm package for a platform/arch pair, or null when there is no build. */
export function bundledPackageName(
  platform: string,
  arch: string
): string | null {
  return PLATFORM_PACKAGES[`${platform}-${arch}`] ?? null;
}

/** Executable file name inside the platform package. */
export function bundledBinaryName(platform: string): string {
  return platform === 'win32' ? 'orderly.exe' : 'orderly';
}

/** Every package the MCP may install, used by the pin check. */
export function bundledPackageNames(): string[] {
  return Object.values(PLATFORM_PACKAGES);
}
