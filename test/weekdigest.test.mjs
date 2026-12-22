import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveRange, collectDigest, renderMarkdown, loadConfig } from '../src/weekdigest.mjs';
import { main } from '../src/cli.mjs';

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weekdigest-test-'));
  const git = (args, env = {}) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.name', 'Tester']);
  git(['config', 'user.email', 'tester@example.com']);
  const commit = (file, content, message, date) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
    git(['add', file]);
    git(['commit', '-q', '-m', message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  };
  return { dir, git, commit };
}

test('resolveRange --week returns last complete Monday–Sunday in the given time zone', () => {
  // Wednesday 2026-12-23 10:00 HKT -> previous Monday 2026-12-14 to Sunday 2026-12-20
  const range = resolveRange({ week: true }, 'Asia/Hong_Kong', new Date('2026-12-23T02:00:00Z'));
  assert.equal(range.label, '2026-12-14 → 2026-12-20');
  assert.equal(range.from.toISOString(), '2026-12-13T16:00:00.000Z');
  assert.equal(range.to.toISOString(), '2026-12-20T15:59:59.999Z');
});

test('collects shipped commits from main and in-progress commits from other branches', () => {
  const { dir, git, commit } = makeRepo();
  commit('src/auth/login.ts', 'a', 'feat(auth): add login', '2026-12-15T10:00:00+08:00');
  git(['checkout', '-q', '-b', 'dev']);
  commit('src/ui/button.ts', 'b', 'fix(ui): button spacing', '2026-12-16T10:00:00+08:00');
  git(['checkout', '-q', 'main']);
  const config = { ...loadConfig(dir), released: ['main'], stages: ['dev'] };
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const digest = collectDigest({ repo: dir, config, range, lang: 'en', scope: 'team' });
  assert.deepEqual(digest.shipped.map((c) => c.subject), ['feat(auth): add login']);
  assert.deepEqual(digest.inProgress.map((s) => [s.stage, s.commits.map((c) => c.subject)]), [['dev', ['fix(ui): button spacing']]]);
  assert.equal(digest.shipped[0].topic, 'auth');
  const md = renderMarkdown(digest);
  assert.match(md, /## Shipped/);
  assert.match(md, /\*\*auth\*\*: feat\(auth\): add login/);
  assert.match(md, /### dev/);
});

test('excludes merge commits by default and supports firstParent release counting', () => {
  const { dir, git, commit } = makeRepo();
  commit('a.txt', 'a', 'feat: base', '2026-12-15T10:00:00+08:00');
  git(['checkout', '-q', '-b', 'feature']);
  commit('b.txt', 'b', 'feat: feature work', '2026-12-16T10:00:00+08:00');
  git(['checkout', '-q', 'main']);
  git(['merge', '--no-ff', '-q', 'feature', '-m', 'Merge feature'], { GIT_AUTHOR_DATE: '2026-12-17T10:00:00+08:00', GIT_COMMITTER_DATE: '2026-12-17T10:00:00+08:00' });
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const plain = collectDigest({ repo: dir, config: { ...loadConfig(dir), released: ['main'] }, range, lang: 'en' });
  assert.ok(plain.shipped.every((c) => !c.subject.startsWith('Merge')));
  assert.ok(plain.shipped.some((c) => c.subject === 'feat: feature work'));
  const firstParent = collectDigest({ repo: dir, config: { ...loadConfig(dir), released: ['main'], firstParent: true }, range, lang: 'en' });
  assert.deepEqual(firstParent.shipped.map((c) => c.subject), ['Merge feature', 'feat: base']);
});

test('CLI prints a markdown digest and JSON output', async () => {
  const { dir, commit } = makeRepo();
  commit('src/ui/page.ts', 'p', 'feat(ui): add page', '2026-12-15T10:00:00+08:00');
  const logs = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk) => { logs.push(String(chunk)); return true; };
  try {
    await main(['--repo', dir, '--from', '2026-12-14', '--to', '2026-12-20', '--lang', 'zh', '--tz', 'Asia/Hong_Kong']);
    await main(['--repo', dir, '--from', '2026-12-14', '--to', '2026-12-20', '--format', 'json', '--tz', 'Asia/Hong_Kong']);
  } finally { process.stdout.write = original; }
  const md = logs[0];
  assert.match(md, /## 已推出/);
  assert.match(md, /\*\*ui\*\*: feat\(ui\): add page/);
  const json = JSON.parse(logs[1]);
  assert.equal(json.shipped.length, 1);
  assert.equal(json.shipped[0].subject, 'feat(ui): add page');
});
