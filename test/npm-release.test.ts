import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../scripts/npm-release.mjs', import.meta.url));

function fakeTools(): { bin: string; log: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'npm-release-'));
  const log = path.join(dir, 'log.jsonl');
  const wrapper = (name: string, body: string) => {
    const file = path.join(dir, name);
    writeFileSync(
      file,
      `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify([${JSON.stringify(name)}, ...args]) + '\\n');
${body}
`
    );
    chmodSync(file, 0o755);
  };
  wrapper('git', `
if (process.env.FAIL_PUSH === '1' && args[0] === 'push') process.exit(7);
if (args[0] === 'rev-parse') process.stdout.write('main\\n');
`);
  wrapper('npx', '');
  return { bin: dir, log };
}

function runRelease(env: Record<string, string>, failPush = false) {
  const { bin, log } = fakeTools();
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
      FAKE_LOG: log,
      FAIL_PUSH: failPush ? '1' : '0',
      CI_SERVER_URL: 'https://gitlab.example.test/',
      CI_PROJECT_PATH: 'group/repo',
      GIT_TOKEN: 'secret',
      CI_COMMIT_BRANCH: 'main',
      ...env,
    },
  });
  const calls = readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as string[]);
  return { result, calls };
}

describe('npm-release wrapper', () => {
  it('authenticates self-hosted GitLab, runs the release helper, then pushes', () => {
    const { result, calls } = runRelease({});
    expect(result.status).toBe(0);
    const auth = Buffer.from('oauth2:secret').toString('base64');
    expect(calls).toEqual([
      ['git', 'remote', 'set-url', 'origin', 'https://gitlab.example.test/group/repo.git'],
      ['git', 'config', '--local', 'http.https://gitlab.example.test/.extraHeader', `Authorization: Basic ${auth}`],
      ['npx', '--yes', '@orderly.network/npm-release'],
      ['git', 'push', '--follow-tags', 'origin', 'HEAD:refs/heads/main'],
    ]);
  });

  it('fails when the post-release push fails', () => {
    const { result, calls } = runRelease({}, true);
    expect(result.status).toBe(7);
    expect(calls.at(-1)).toEqual(['git', 'push', '--follow-tags', 'origin', 'HEAD:refs/heads/main']);
  });
});
