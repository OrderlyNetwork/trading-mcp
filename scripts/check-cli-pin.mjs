#!/usr/bin/env node
/**
 * Build-time guard: the pinned CLI release, the platform packages the server
 * depends on, and the bundled schema must describe the same CLI.
 *
 * They are three hand-maintained places (`bundled-cli.ts`, `package.json`,
 * the generated `bundled-schema.ts`) that can silently drift; this fails the
 * release instead.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');

const pkg = JSON.parse(read('package.json'));
const cliSource = read('src/cli/bundled-cli.ts');

const version = cliSource.match(/BUNDLED_CLI_VERSION = '([^']+)'/)?.[1];
const packages = [
  ...new Set(
    [...cliSource.matchAll(/'(@orderly\.network\/cli-[a-z0-9-]+)'/g)].map((m) =>
      m[0].slice(1, -1).trim()
    )
  ),
];
const schemaVersion = read('src/cli/bundled-schema.ts').match(
  /"version":\s*"([^"]+)"/
)?.[1];

const errors = [];

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  errors.push(`src/cli/bundled-cli.ts: BUNDLED_CLI_VERSION is missing or not semver`);
}
if (packages.length === 0) {
  errors.push('src/cli/bundled-cli.ts: no @orderly.network/cli-* packages found');
}
if (!schemaVersion) {
  errors.push('src/cli/bundled-schema.ts: no schema version found');
} else if (schemaVersion !== version) {
  errors.push(
    `bundled schema is v${schemaVersion} but the pinned CLI is v${version}; run scripts/update-bundled-schema.mjs against the pinned binary`
  );
}

const optional = pkg.optionalDependencies ?? {};
const declared = Object.keys(optional).filter((name) =>
  name.startsWith('@orderly.network/cli-')
);

for (const name of packages) {
  if (!(name in optional)) {
    errors.push(`package.json: ${name} is missing from optionalDependencies`);
  } else if (optional[name] !== version) {
    errors.push(
      `package.json: ${name} is pinned to ${optional[name]}, expected ${version}`
    );
  }
}
for (const name of declared) {
  if (!packages.includes(name)) {
    errors.push(`package.json: ${name} is not listed in src/cli/bundled-cli.ts`);
  }
}

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`check-cli-pin: ${error}\n`);
  process.exit(1);
}

process.stdout.write(
  `check-cli-pin: ok - ${packages.length} platform packages at v${version}\n`
);
