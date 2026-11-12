import { chmodSync, copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUNDLED_CLI_VERSION,
  bundledBinaryName,
  bundledPackageName,
} from '../src/cli/bundled-cli.js';
import { locateCli, resolveBundledCli } from '../src/cli/locate.js';
import { FAKE_BIN, FIXTURE_SCHEMA_PATH, stringEnv } from './helpers.js';

/** A copy of the fake CLI in a fresh directory, ready to be found on PATH. */
function fakeOnPath(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'orderly-path-'));
  const bin = path.join(dir, 'orderly');
  copyFileSync(FAKE_BIN, bin);
  // The fake CLI reads the fixture schema from its own directory.
  copyFileSync(FIXTURE_SCHEMA_PATH, path.join(dir, 'schema.json'));
  chmodSync(bin, 0o755);
  // Keep the real PATH behind it: the fake CLI's shebang needs node.
  return `${dir}${path.delimiter}${process.env.PATH ?? ''}`;
}

describe('bundled CLI packages', () => {
  it('maps every published platform to its npm package', () => {
    expect(bundledPackageName('linux', 'x64')).toBe('@orderly.network/cli-linux-x64');
    expect(bundledPackageName('linux', 'arm64')).toBe('@orderly.network/cli-linux-arm64');
    expect(bundledPackageName('darwin', 'x64')).toBe('@orderly.network/cli-darwin-x64');
    expect(bundledPackageName('darwin', 'arm64')).toBe('@orderly.network/cli-darwin-arm64');
    expect(bundledPackageName('win32', 'x64')).toBe('@orderly.network/cli-win32-x64');
    expect(bundledPackageName('win32', 'arm64')).toBe('@orderly.network/cli-win32-arm64');
  });

  it('returns null for platforms without a build', () => {
    expect(bundledPackageName('freebsd', 'x64')).toBeNull();
    expect(bundledPackageName('linux', 'ia32')).toBeNull();
    expect(resolveBundledCli('freebsd', 'x64')).toBeNull();
  });

  it('uses orderly.exe on windows', () => {
    expect(bundledBinaryName('win32')).toBe('orderly.exe');
    expect(bundledBinaryName('linux')).toBe('orderly');
  });

  it('pins a semver release', () => {
    expect(BUNDLED_CLI_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('bundled binary discovery', () => {
  it('prefers the bundled binary over PATH', async () => {
    const discovery = await locateCli(
      stringEnv({ ORDERLY_BIN: '', PATH: fakeOnPath() }),
      { bundledResolver: () => FAKE_BIN }
    );
    expect(discovery.location?.kind).toBe('bundled');
    expect(discovery.location?.bin).toBe(FAKE_BIN);
    expect(discovery.location?.schema.version).toBe('2.0.1');
  });

  it('lets ORDERLY_BIN override the bundled binary', async () => {
    const discovery = await locateCli(
      stringEnv({ ORDERLY_BIN: FAKE_BIN }),
      { bundledResolver: () => '/nonexistent/orderly' }
    );
    expect(discovery.location?.kind).toBe('env');
    expect(discovery.location?.bin).toBe(FAKE_BIN);
  });

  it('falls back to PATH when the platform has no bundled build', async () => {
    const discovery = await locateCli(
      stringEnv({ ORDERLY_BIN: '', PATH: fakeOnPath() }),
      { bundledResolver: () => null }
    );
    expect(discovery.location?.kind).toBe('path');
    expect(discovery.location?.bin.endsWith('orderly')).toBe(true);
  });

  it('still advertises the bundled schema when nothing is installed', async () => {
    const discovery = await locateCli(
      stringEnv({ ORDERLY_BIN: '', PATH: '' }),
      { bundledResolver: () => null }
    );
    expect(discovery.location).toBeNull();
    expect(discovery.bundledSchema?.version).toBeDefined();
    expect(discovery.error).toContain('No usable "orderly" CLI');
  });
});
