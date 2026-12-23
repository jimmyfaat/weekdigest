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

async function captureMain(argv) {
  const logs = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk) => { logs.push(String(chunk)); return true; };
  try { await main(argv); } finally { process.stdout.write = original; }
  return logs.join('');
}

test('--scope me matches any configured author email', () => {
  const { dir, git, commit } = makeRepo();
  commit('src/a.ts', 'a', 'feat: my work', '2026-12-15T10:00:00+08:00');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b');
  git(['add', 'b.txt']);
  git(['commit', '-q', '-m', 'fix: someone else'], {
    GIT_AUTHOR_DATE: '2026-12-16T10:00:00+08:00', GIT_COMMITTER_DATE: '2026-12-16T10:00:00+08:00',
    GIT_AUTHOR_EMAIL: 'other@example.com', GIT_COMMITTER_EMAIL: 'other@example.com',
  });
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const config = { ...loadConfig(dir), released: ['main'] };
  const digest = collectDigest({ repo: dir, config, range, lang: 'en', scope: 'me', authors: ['tester@example.com', 'work@example.com'] });
  assert.deepEqual(digest.shipped.map((c) => c.subject), ['feat: my work']);
  assert.equal(digest.filteredCount, 1);
});

test('dateField author filters by author date instead of committer date', () => {
  const { dir, git } = makeRepo();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  git(['add', 'a.txt']);
  git(['commit', '-q', '-m', 'feat: written earlier'], { GIT_AUTHOR_DATE: '2026-12-10T10:00:00+08:00', GIT_COMMITTER_DATE: '2026-12-15T10:00:00+08:00' });
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const base = { ...loadConfig(dir), released: ['main'] };
  const byCommit = collectDigest({ repo: dir, config: base, range, lang: 'en' });
  assert.deepEqual(byCommit.shipped.map((c) => c.subject), ['feat: written earlier']);
  const byAuthor = collectDigest({ repo: dir, config: { ...base, dateField: 'author' }, range, lang: 'en' });
  assert.deepEqual(byAuthor.shipped, []);
});

test('cherry-picked commits are not counted twice (patch-id)', () => {
  const { dir, git, commit } = makeRepo();
  commit('base.txt', 'base', 'feat: base', '2026-12-14T10:00:00+08:00');
  git(['checkout', '-q', '-b', 'dev']);
  commit('feature.txt', 'f', 'feat(auth): login', '2026-12-15T10:00:00+08:00');
  const devSha = git(['rev-parse', 'HEAD']).trim();
  git(['checkout', '-q', 'main']);
  git(['cherry-pick', devSha], { GIT_COMMITTER_DATE: '2026-12-16T10:00:00+08:00', GIT_AUTHOR_DATE: '2026-12-15T10:00:00+08:00' });
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const digest = collectDigest({ repo: dir, config: { ...loadConfig(dir), released: ['main'], stages: ['dev'] }, range, lang: 'en' });
  assert.ok(digest.shipped.some((c) => c.subject === 'feat(auth): login'));
  assert.deepEqual(digest.inProgress[0].commits, []);
});

test('noise filter drops version bumps and bots', () => {
  const { dir, git, commit } = makeRepo();
  commit('src/x.ts', 'x', 'feat(x): real work', '2026-12-15T10:00:00+08:00');
  commit('package.json', '1', 'chore: release v2.0.0', '2026-12-16T10:00:00+08:00');
  fs.writeFileSync(path.join(dir, 'y.txt'), 'y');
  git(['add', 'y.txt']);
  git(['commit', '-q', '-m', 'chore: bump dependencies'], {
    GIT_AUTHOR_DATE: '2026-12-17T10:00:00+08:00', GIT_COMMITTER_DATE: '2026-12-17T10:00:00+08:00',
    GIT_AUTHOR_NAME: 'dependabot[bot]', GIT_AUTHOR_EMAIL: 'dependabot[bot]@users.noreply.github.com',
    GIT_COMMITTER_NAME: 'dependabot[bot]', GIT_COMMITTER_EMAIL: 'dependabot[bot]@users.noreply.github.com',
  });
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const digest = collectDigest({ repo: dir, config: { ...loadConfig(dir), released: ['main'] }, range, lang: 'en' });
  assert.deepEqual(digest.shipped.map((c) => c.subject), ['feat(x): real work']);
  assert.equal(digest.filteredCount, 2);
});

test('multiple repos can be combined from --repo or config repos', async () => {
  const a = makeRepo();
  const b = makeRepo();
  a.commit('src/a.ts', 'a', 'feat(a): work in a', '2026-12-15T10:00:00+08:00');
  b.commit('src/b.ts', 'b', 'feat(b): work in b', '2026-12-16T10:00:00+08:00');
  const md = await captureMain(['--repo', a.dir, '--repo', b.dir, '--from', '2026-12-14', '--to', '2026-12-20', '--tz', 'Asia/Hong_Kong']);
  assert.match(md, new RegExp(`### ${path.basename(a.dir)}`));
  assert.match(md, new RegExp(`### ${path.basename(b.dir)}`));
  assert.match(md, /feat\(a\): work in a/);
  assert.match(md, /feat\(b\): work in b/);
  const json = JSON.parse(await captureMain(['--repo', a.dir, '--repo', b.dir, '--from', '2026-12-14', '--to', '2026-12-20', '--tz', 'Asia/Hong_Kong', '--format', 'json']));
  assert.equal(json.repos.length, 2);
  assert.equal(new Set(json.shipped.map((c) => c.repo)).size, 2);

  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'weekdigest-cfg-'));
  const cfgFile = path.join(cfgDir, '.weekdigest.json');
  fs.writeFileSync(cfgFile, JSON.stringify({ repos: [a.dir, b.dir] }));
  const md2 = await captureMain(['--config', cfgFile, '--from', '2026-12-14', '--to', '2026-12-20', '--tz', 'Asia/Hong_Kong']);
  assert.match(md2, /feat\(a\): work in a/);
  assert.match(md2, /feat\(b\): work in b/);
});

test('errors: not a git repo, and --scope me without an email', async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'weekdigest-empty-'));
  await assert.rejects(() => main(['--repo', empty, '--from', '2026-12-14', '--to', '2026-12-20', '--tz', 'UTC']), /Not a git repository/);
  const { dir, git, commit } = makeRepo();
  commit('a.txt', 'a', 'feat: x', '2026-12-15T10:00:00+08:00');
  git(['config', 'user.email', '']);
  assert.throws(() => collectDigest({
    repo: dir, config: { ...loadConfig(dir), released: ['main'] },
    range: resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong'), lang: 'en', scope: 'me',
  }), /user\.email/);
  assert.throws(() => resolveRange({ since: 'nope' }, 'UTC'), /--since/);
});

test('sections and labels are customisable; contributors behaves like team', async () => {
  const { dir, commit, git } = makeRepo();
  commit('src/a.ts', 'a', 'feat(a): x', '2026-12-15T10:00:00+08:00');
  fs.writeFileSync(path.join(dir, '.weekdigest.json'), JSON.stringify({ labels: { title: '週報', shipped: '完成' }, sections: ['shipped'] }));
  const md = await captureMain(['--repo', dir, '--from', '2026-12-14', '--to', '2026-12-20', '--tz', 'Asia/Hong_Kong']);
  assert.match(md, /^# 週報｜/);
  assert.match(md, /## 完成/);
  assert.ok(!/In progress/.test(md));
  const md2 = await captureMain(['--repo', dir, '--from', '2026-12-14', '--to', '2026-12-20', '--tz', 'Asia/Hong_Kong', '--section', 'inProgress']);
  assert.match(md2, /## In progress/);
  assert.ok(!/## Shipped/.test(md2));
  await assert.rejects(() => main(['--repo', dir, '--from', '2026-12-14', '--to', '2026-12-20', '--tz', 'Asia/Hong_Kong', '--section', 'bogus']), /Unknown section/);
  const digest = collectDigest({ repo: dir, config: loadConfig(dir), range: resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong'), lang: 'en', scope: 'contributors' });
  assert.equal(digest.shipped.length, 1);
  assert.equal(digest.scope, 'contributors');
  assert.ok(git);
});

test('topics step deeper when one module folder swallows everything, and drop when nothing distinguishes', () => {
  const files = [
    'src/app/coreModule/analyticsModule/a.ts',
    'src/app/coreModule/analyticsModule/b.ts',
    'src/app/coreModule/formbuilder/c.ts',
    'src/app/coreModule/users/d.ts',
    'src/app/coreModule/booking/e.ts',
    'src/app/coreModule/shop/f.ts',
  ];
  const { dir, commit } = makeRepo();
  files.forEach((file, i) => commit(file, `x${i}`, `update ${i}`, '2026-12-15T10:00:00+08:00'));
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const digest = collectDigest({ repo: dir, config: { ...loadConfig(dir), released: ['main'] }, range, lang: 'en' });
  assert.deepEqual(new Set(digest.shipped.map((c) => c.topic)), new Set(['analyticsmodule', 'formbuilder', 'users', 'booking', 'shop']));

  const flat = makeRepo();
  for (let i = 0; i < 5; i++) flat.commit(`application/controllers/amf/2.8/file${i}.php`, `p${i}`, `update ${i}`, '2026-12-15T10:00:00+08:00');
  const flatDigest = collectDigest({ repo: flat.dir, config: { ...loadConfig(flat.dir), released: ['main'] }, range, lang: 'en' });
  assert.ok(flatDigest.shipped.every((c) => c.topic === null));
});

test('cherry-picks are deduped across stages, not only against released', () => {
  const { dir, git, commit } = makeRepo();
  commit('base.txt', 'base', 'feat: base', '2026-12-14T10:00:00+08:00');
  git(['checkout', '-q', '-b', 'dev']);
  commit('feature.txt', 'f', 'feat(auth): login', '2026-12-15T10:00:00+08:00');
  const devSha = git(['rev-parse', 'HEAD']).trim();
  git(['checkout', '-q', 'main']);
  git(['checkout', '-q', '-b', 'pre']);
  git(['cherry-pick', devSha], { GIT_COMMITTER_DATE: '2026-12-16T10:00:00+08:00', GIT_AUTHOR_DATE: '2026-12-15T10:00:00+08:00' });
  git(['checkout', '-q', 'main']);
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const digest = collectDigest({ repo: dir, config: { ...loadConfig(dir), released: ['main'], stages: ['pre', 'dev'] }, range, lang: 'en' });
  assert.deepEqual(digest.inProgress.map((s) => [s.stage, s.commits.map((c) => c.subject)]), [['pre', ['feat(auth): login']], ['dev', []]]);
});

test('drops a stage cherry-pick of shipped work even after the stage merged the released branch', () => {
  const { dir, git, commit } = makeRepo();
  commit('base.txt', 'base', 'feat: base', '2026-12-14T10:00:00+08:00');
  git(['checkout', '-q', '-b', 'dev']);
  commit('feature.txt', 'f', 'feat(auth): login', '2026-12-15T10:00:00+08:00');
  const devSha = git(['rev-parse', 'HEAD']).trim();
  git(['checkout', '-q', 'main']);
  git(['cherry-pick', devSha], { GIT_COMMITTER_DATE: '2026-12-16T10:00:00+08:00', GIT_AUTHOR_DATE: '2026-12-15T10:00:00+08:00' });
  git(['checkout', '-q', 'dev']);
  git(['merge', '-q', '--no-edit', 'main'], { GIT_COMMITTER_DATE: '2026-12-17T10:00:00+08:00', GIT_AUTHOR_DATE: '2026-12-17T10:00:00+08:00' });
  const range = resolveRange({ from: '2026-12-14', to: '2026-12-20' }, 'Asia/Hong_Kong');
  const digest = collectDigest({ repo: dir, config: { ...loadConfig(dir), released: ['main'], stages: ['dev'] }, range, lang: 'en' });
  assert.deepEqual(digest.shipped.map((c) => c.subject), ['feat(auth): login', 'feat: base']);
  assert.deepEqual(digest.inProgress[0].commits, []);
});
