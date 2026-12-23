import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const VERSION = '0.2.0';

export function git(repo, args, { allowFail = false } = {}) {
  try {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (allowFail) return null;
    const stderr = String((error && error.stderr) || (error && error.message) || '');
    throw new Error(`git ${args.join(' ')} failed: ${stderr.trim().split('\n')[0]}`);
  }
}

export const DEFAULT_CONFIG = {
  released: null,
  stages: [],
  firstParent: false,
  ignore: [],
  lang: 'en',
  scope: 'team',
  noise: true,
  authors: [],
  dateField: 'commit',
  repos: [],
};

export function loadConfig(repo, configPath) {
  const file = configPath ? path.resolve(configPath) : path.join(repo, '.weekdigest.json');
  let user = {};
  if (fs.existsSync(file)) {
    try { user = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { throw new Error(`Invalid config ${file}: ${error.message}`); }
  }
  return { ...DEFAULT_CONFIG, ...user };
}

export function tzParts(date, tz) {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const parts = Object.fromEntries(fmt.formatToParts(date).filter((x) => x.type !== 'literal').map((x) => [x.type, x.value]));
  return { year: +parts.year, month: +parts.month, day: +parts.day, hour: +parts.hour, minute: +parts.minute, second: +parts.second };
}

function tzOffsetMs(date, tz) {
  const p = tzParts(date, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}

export function tzDayStart(y, m, d, tz) {
  const guess = new Date(Date.UTC(y, m - 1, d, 12));
  const offset = tzOffsetMs(guess, tz);
  return new Date(Date.UTC(y, m - 1, d) - offset);
}

export function addDays({ year, month, day }, days) {
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

function isoDate(parts) {
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function dateInTz(date, tz) {
  return isoDate(tzParts(date, tz));
}

export function resolveRange(options, tz, now = new Date()) {
  if (options.from || options.to) {
    if (!options.from) throw new Error('--to requires --from');
    const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); if (!m) throw new Error('Dates must be YYYY-MM-DD'); return { year: +m[1], month: +m[2], day: +m[3] }; };
    const fromParts = parse(options.from);
    const toParts = parse(options.to || dateInTz(now, tz));
    const from = tzDayStart(fromParts.year, fromParts.month, fromParts.day, tz);
    const to = new Date(tzDayStart(toParts.year, toParts.month, toParts.day, tz).getTime() + 86400000 - 1);
    return { from, to, label: `${isoDate(fromParts)} → ${isoDate(toParts)}` };
  }
  if (options.since) {
    const m = /^(\d+)([dw])$/.exec(options.since);
    if (!m) throw new Error('--since expects e.g. 7d or 2w');
    const days = m[2] === 'w' ? Number(m[1]) * 7 : Number(m[1]);
    const from = new Date(now.getTime() - days * 86400000);
    return { from, to: now, label: `${dateInTz(from, tz)} → ${dateInTz(now, tz)}` };
  }
  const today = tzParts(now, tz);
  const dow = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
  const thisMonday = addDays(today, -((dow + 6) % 7));
  const lastMonday = addDays(thisMonday, -7);
  const lastSunday = addDays(lastMonday, 6);
  const from = tzDayStart(lastMonday.year, lastMonday.month, lastMonday.day, tz);
  const to = new Date(tzDayStart(lastSunday.year, lastSunday.month, lastSunday.day, tz).getTime() + 86400000 - 1);
  return { from, to, label: `${isoDate(lastMonday)} → ${isoDate(lastSunday)}` };
}

export function resolveRef(repo, name) {
  for (const candidate of [name, `refs/heads/${name}`, `refs/remotes/origin/${name}`]) {
    const out = git(repo, ['rev-parse', '--verify', '--quiet', `${candidate}^{commit}`], { allowFail: true });
    if (out && out.trim()) return candidate;
  }
  return null;
}

const LOG_FORMAT = '%x1e%H%x00%an%x00%ae%x00%aI%x00%cI%x00%s%x00%b';

export function logCommits(repo, args) {
  const out = git(repo, ['log', `--format=${LOG_FORMAT}`, ...args], { allowFail: true });
  if (!out) return [];
  const commits = [];
  for (const record of out.split('\x1e')) {
    const trimmed = record.replace(/^\s+|\s+$/g, '');
    if (!trimmed) continue;
    const [hash, authorName, authorEmail, authorDate, commitDate, subject, ...body] = trimmed.split('\x00');
    if (!hash || !subject) continue;
    commits.push({ hash, authorName, authorEmail, authorDate, commitDate, subject, body: body.join('\x00').trim() });
  }
  return commits;
}

export function commitFiles(repo, hash) {
  const out = git(repo, ['show', '--name-only', '--format=', '--first-parent', hash], { allowFail: true }) || '';
  return out.split('\n').map((line) => line.trim()).filter(Boolean);
}

function cherryEquivalents(repo, upstream, head) {
  const out = git(repo, ['cherry', upstream, head], { allowFail: true }) || '';
  const equivalents = new Set();
  for (const line of out.split('\n')) {
    const [mark, sha] = line.trim().split(/\s+/);
    if (mark === '-' && sha) equivalents.add(sha);
  }
  return equivalents;
}

// Patch-ids for a list of commits: same change ⇒ same id, whatever the hash,
// author date or conflict resolution around it. Returns Map<sha, patchId>.
// Merge commits and empty commits have no diff, so they get no entry.
export function patchIds(repo, hashes) {
  const ids = new Map();
  if (!hashes.length) return ids;
  let out;
  try {
    out = execFileSync('sh', ['-c', 'git -C "$1" diff-tree --stdin -p | git patch-id --stable', 'sh', repo], {
      encoding: 'utf8',
      input: hashes.join('\n') + '\n',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch {
    return ids;
  }
  for (const line of out.split('\n')) {
    const [id, sha] = line.trim().split(/\s+/);
    if (id && sha) ids.set(sha, id);
  }
  return ids;
}

function globToRegex(glob) {
  let out = '^';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') { out += '.*'; i++; if (glob[i + 1] === '/') i++; }
      else out += '[^/]*';
    } else if (ch === '?') out += '[^/]';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(out + '$');
}

const NOISE_SUBJECTS = [
  /^chore(\([^)]*\))?!?:\s*(release|version|bump)/i,
  /^(release|version)\s+v?\d/i,
  /^v?\d+\.\d+\.\d+(\s.*)?$/,
  /^bump\s+.*\b(version|deps?|dependencies)\b/i,
  /^(dependabot|renovate)\b/i,
];
const NOISE_AUTHORS = /\[bot\]|dependabot|renovate/i;

export function isNoiseCommit(commit, config) {
  if (config.noise === false) return false;
  if (NOISE_AUTHORS.test(commit.authorEmail || '') || NOISE_AUTHORS.test(commit.authorName || '')) return true;
  return NOISE_SUBJECTS.some((pattern) => pattern.test(commit.subject || ''));
}

const PATH_SKIP = new Set(['src', 'app', 'apps', 'application', 'controllers', 'models', 'views', 'assets', 'static', 'locales', 'lib', 'libs', 'packages', 'components', 'pages', 'public', 'server', 'client', 'www', 'scripts', 'tests', 'test', 'docs', 'internal', 'pkg', 'cmd', 'modules']);

// Candidate topics in preference order: conventional-commit scope first,
// then the non-boilerplate path segments of the first file that has a directory.
export function topicCandidates(commit, files) {
  const out = [];
  const conventional = /^[a-zA-Z]+\(([^)]+)\)!?:/.exec(commit.subject || '');
  if (conventional) out.push(conventional[1].toLowerCase());
  for (const file of files) {
    const parts = file.split('/').filter(Boolean).slice(0, -1);
    let added = false;
    for (const part of parts) {
      const lower = part.toLowerCase();
      if (PATH_SKIP.has(lower)) continue;
      if (!out.includes(lower)) out.push(lower);
      added = true;
    }
    if (added) break;
  }
  return out;
}

export function topicFor(commit, files) {
  return topicCandidates(commit, files)[0] || null;
}

// When one topic swallows most of the commits (e.g. every file lives under one
// module folder), it tells the reader nothing. Walk deeper into the path for
// all commits; if even that stays dominated, drop topics entirely.
export const TOPIC_DOMINANT_SHARE = 0.5;
export const TOPIC_MIN_COMMITS = 5;

export function assignTopics(commits) {
  const withCandidates = commits.filter((c) => Array.isArray(c.topicCandidates) && c.topicCandidates.length);
  let depth = 0;
  let drop = false;
  if (withCandidates.length >= TOPIC_MIN_COMMITS) {
    const tally = (d) => {
      const counts = new Map();
      for (const c of withCandidates) {
        const topic = c.topicCandidates[d];
        if (topic) counts.set(topic, (counts.get(topic) || 0) + 1);
      }
      return counts;
    };
    const topShare = (counts) => {
      let count = 0;
      for (const value of counts.values()) if (value > count) count = value;
      return withCandidates.length ? count / withCandidates.length : 0;
    };
    let share = topShare(tally(0));
    while (share > TOPIC_DOMINANT_SHARE) {
      const nextCounts = tally(depth + 1);
      if (!nextCounts.size) break;
      const nextShare = topShare(nextCounts);
      if (nextShare >= share) break;
      depth++;
      share = nextShare;
    }
    drop = share > TOPIC_DOMINANT_SHARE;
  } else {
    drop = false;
  }
  for (const c of commits) {
    if (!Array.isArray(c.topicCandidates)) continue;
    c.topic = drop ? null : (c.topicCandidates[depth] || null);
    delete c.topicCandidates;
  }
  return commits;
}

export function mergeInnerSubjects(repo, hash) {
  const parents = (git(repo, ['rev-list', '--parents', '-n', '1', hash], { allowFail: true }) || '').trim().split(/\s+/).slice(1);
  if (parents.length < 2) return [];
  const out = git(repo, ['log', '--no-merges', '--format=%s', '-n', '5', `${hash}^1..${hash}^2`], { allowFail: true }) || '';
  return out.split('\n').map((line) => line.trim()).filter(Boolean);
}

export function collectDigest({ repo, config, range, lang, scope = config.scope || 'team', authors }) {
  const releasedNames = Array.isArray(config.released) && config.released.length ? config.released : ['main', 'master'];
  let releasedRef = null;
  for (const name of releasedNames) { releasedRef = resolveRef(repo, name); if (releasedRef) break; }
  if (!releasedRef) throw new Error(`Could not find a released branch (tried: ${releasedNames.join(', ')})`);

  const dateField = config.dateField === 'author' ? 'author' : 'commit';
  if (config.dateField !== undefined && !['commit', 'author'].includes(config.dateField)) {
    throw new Error(`Invalid dateField: ${config.dateField} (expected commit or author)`);
  }
  const inRange = (iso) => {
    const time = Date.parse(iso);
    return time >= range.from.getTime() && time <= range.to.getTime();
  };
  // git log --since/--until filter on the committer date; author mode filters in JS instead.
  const readLog = (args) => {
    const list = logCommits(repo, args);
    return dateField === 'author' ? list.filter((c) => inRange(c.authorDate)) : list;
  };
  const sinceArgs = dateField === 'author' ? [] : ['--since', range.from.toISOString(), '--until', range.to.toISOString()];
  const shippedArgs = [...sinceArgs, config.firstParent ? '--first-parent' : '--no-merges', releasedRef];
  let shipped = readLog(shippedArgs).map((commit) => ({ ...commit }));

  const stageRefs = (config.stages || []).map((name) => ({ name, ref: resolveRef(repo, name) })).filter((stage) => stage.ref);
  const seen = new Set(shipped.map((c) => c.hash));
  const seenPatches = new Set(patchIds(repo, shipped.map((c) => c.hash)).values());
  // A stage may hold a cherry-pick of work already shipped or on a higher
  // stage. `git cherry` catches copies of anything ever shipped; patch-ids
  // against the in-range shipped commits catch the rest (e.g. when the stage
  // merged the released branch, so `git cherry` no longer sees the copy).
  const stageCheckpoints = [releasedRef];
  const dedupe = (list, ref) => {
    const equivalents = new Set();
    if (ref) {
      for (const checkpoint of stageCheckpoints) {
        for (const sha of cherryEquivalents(repo, checkpoint, ref)) equivalents.add(sha);
      }
    }
    const ids = patchIds(repo, list.map((c) => c.hash));
    const kept = list.filter((c) => {
      if (seen.has(c.hash) || equivalents.has(c.hash)) return false;
      const id = ids.get(c.hash);
      return !(id && seenPatches.has(id));
    });
    for (const c of kept) seen.add(c.hash);
    for (const id of ids.values()) seenPatches.add(id);
    return kept;
  };
  const inProgress = [];
  if (stageRefs.length) {
    for (const stage of stageRefs) {
      const list = dedupe(readLog([...sinceArgs, '--no-merges', stage.ref, `^${releasedRef}`]), stage.ref);
      inProgress.push({ stage: stage.name, commits: list });
      stageCheckpoints.push(stage.ref);
    }
  } else {
    const list = dedupe(readLog([...sinceArgs, '--no-merges', '--all', `^${releasedRef}`]));
    inProgress.push({ stage: null, commits: list });
  }

  const authorList = (Array.isArray(authors) && authors.length ? authors : config.authors) || [];
  let meEmails = null;
  if (scope === 'me') {
    const emails = authorList.length ? authorList : [(git(repo, ['config', 'user.email'], { allowFail: true }) || '').trim()];
    meEmails = new Set(emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean));
    if (!meEmails.size) throw new Error('--scope me needs git config user.email or config.authors');
  }
  const ignorePatterns = (config.ignore || []).map(globToRegex);

  const decorate = (commit) => {
    const files = commitFiles(repo, commit.hash);
    const candidates = topicCandidates(commit, files);
    const topic = candidates[0] || null;
    let noise = isNoiseCommit(commit, config) || files.some((f) => ignorePatterns.some((re) => re.test(f)));
    let displaySubject;
    let innerSubjects;
    if (/^Merge /.test(commit.subject || '')) {
      if (/^Merge (remote-tracking )?branch ['"]?(origin\/)?(master|main)['"]?/i.test(commit.subject)) noise = true;
      else {
        innerSubjects = mergeInnerSubjects(repo, commit.hash);
        if (innerSubjects.length) displaySubject = innerSubjects.slice(0, 3).join('; ') + (innerSubjects.length > 3 ? '…' : '');
        else noise = true;
      }
    }
    const outOfScope = scope === 'me' && !meEmails.has((commit.authorEmail || '').toLowerCase());
    return { ...commit, files, topic, topicCandidates: candidates, ...(displaySubject ? { displaySubject } : {}), ...(innerSubjects ? { innerSubjects } : {}), filtered: noise || outOfScope, filterReason: noise ? 'noise' : outOfScope ? 'other-author' : null };
  };
  const decoratedShipped = shipped.map(decorate);
  const decoratedInProgress = inProgress.map((stage) => ({ stage: stage.stage, commits: stage.commits.map(decorate) }));

  const activeShipped = decoratedShipped.filter((c) => !c.filtered);
  const activeInProgress = decoratedInProgress.map((stage) => ({ stage: stage.stage, commits: stage.commits.filter((c) => !c.filtered) }));
  assignTopics([...activeShipped, ...activeInProgress.flatMap((stage) => stage.commits)]);
  for (const commit of [...decoratedShipped, ...decoratedInProgress.flatMap((stage) => stage.commits)]) {
    if (Array.isArray(commit.topicCandidates)) { commit.topic = null; delete commit.topicCandidates; }
  }
  const filteredCount = decoratedShipped.filter((c) => c.filtered).length + decoratedInProgress.reduce((sum, s) => sum + s.commits.filter((c) => c.filtered).length, 0);

  return {
    version: VERSION,
    repo, lang, scope,
    range: { from: range.from.toISOString(), to: range.to.toISOString(), label: range.label },
    releasedRef,
    shipped: activeShipped,
    inProgress: activeInProgress,
    filteredCount,
  };
}

const LABELS = {
  en: { title: 'Weekdigest', shipped: 'Shipped', inProgress: 'In progress', none: '(none)', by: 'By', filtered: 'filtered' },
  zh: { title: 'Weekdigest 週報', shipped: '已推出', inProgress: '進行中', none: '（無）', by: '按作者', filtered: '已過濾' },
};

export const SECTION_NAMES = ['shipped', 'inProgress'];

export function labelsFor(lang, overrides = {}) {
  const base = { ...(lang && lang.toLowerCase().startsWith('zh') ? LABELS.zh : LABELS.en) };
  for (const key of Object.keys(base)) {
    const value = overrides ? overrides[key] : undefined;
    if (typeof value === 'string' && value.trim()) base[key] = value;
  }
  return base;
}

export function normalizeSections(sections) {
  if (!Array.isArray(sections) || sections.length === 0) return [...SECTION_NAMES];
  for (const name of sections) {
    if (!SECTION_NAMES.includes(name)) throw new Error(`Unknown section: ${name} (expected shipped or inProgress)`);
  }
  return sections;
}

function bullet(c) { return `${c.topic ? `**${c.topic}**: ` : ''}${c.displaySubject || c.subject}`; }

function renderCommitList(commits, t, byAuthor) {
  if (!commits.length) return [`- ${t.none}`];
  if (!byAuthor) return commits.map((c) => `- ${bullet(c)}`);
  const groups = new Map();
  for (const c of commits) {
    const key = c.authorName || c.authorEmail || '?';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const out = [];
  for (const [name, list] of groups) {
    out.push(`**${name}**`, ...list.map((c) => `- ${bullet(c)}`));
  }
  return out;
}

export function renderMarkdown(digest, { byAuthor = false, sections, labels } = {}) {
  const t = labelsFor(digest.lang, labels);
  const wanted = normalizeSections(sections);
  const lines = [`# ${t.title}｜${digest.range.label}`, ''];

  if (wanted.includes('shipped')) {
    lines.push(`## ${t.shipped}`, ...renderCommitList(digest.shipped, t, byAuthor), '');
  }
  if (wanted.includes('inProgress')) {
    lines.push(`## ${t.inProgress}`);
    for (const stage of digest.inProgress) {
      if (stage.stage) lines.push(`### ${stage.stage}`);
      lines.push(...renderCommitList(stage.commits, t, byAuthor), '');
    }
  }
  return lines.join('\n').trimEnd() + '\n';
}

export function repoNameOf(repoPath) {
  return path.basename(path.resolve(repoPath));
}

export function collectMultiDigest({ repos, range, lang, scope, authors }) {
  const digests = repos.map((entry) => {
    const digest = collectDigest({ repo: entry.path, config: entry.config, range, lang, scope, authors });
    return { ...digest, name: entry.name || repoNameOf(entry.path) };
  });
  const shipped = [];
  const inProgress = [];
  let filteredCount = 0;
  for (const digest of digests) {
    shipped.push(...digest.shipped.map((c) => ({ ...c, repo: digest.name })));
    for (const stage of digest.inProgress) {
      inProgress.push({ repo: digest.name, stage: stage.stage, commits: stage.commits.map((c) => ({ ...c, repo: digest.name })) });
    }
    filteredCount += digest.filteredCount;
  }
  return {
    version: VERSION,
    lang,
    scope,
    range: { from: range.from.toISOString(), to: range.to.toISOString(), label: range.label },
    repos: digests,
    shipped,
    inProgress,
    filteredCount,
  };
}

export function renderMarkdownMulti(digests, { byAuthor = false, sections, labels } = {}) {
  const first = digests[0];
  const t = labelsFor(first.lang, labels);
  const wanted = normalizeSections(sections);
  const lines = [`# ${t.title}｜${first.range.label}`, ''];
  if (wanted.includes('shipped')) {
    lines.push(`## ${t.shipped}`);
    for (const digest of digests) {
      lines.push(`### ${digest.name}`, ...renderCommitList(digest.shipped, t, byAuthor), '');
    }
  }
  if (wanted.includes('inProgress')) {
    lines.push(`## ${t.inProgress}`);
    for (const digest of digests) {
      for (const stage of digest.inProgress) {
        lines.push(`### ${digest.name}${stage.stage ? ` · ${stage.stage}` : ''}`);
        lines.push(...renderCommitList(stage.commits, t, byAuthor), '');
      }
    }
  }
  return lines.join('\n').trimEnd() + '\n';
}
