import path from 'node:path';
import { VERSION, loadConfig, resolveRange, collectDigest, renderMarkdown, labelsFor, git } from './weekdigest.mjs';

const VALUE_OPTIONS = new Set(['repo', 'config', 'since', 'from', 'to', 'tz', 'lang', 'scope', 'format', 'model', 'base-url']);

export function parseArgs(argv) {
  const opts = { format: 'md' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`);
    let key = arg.slice(2);
    let value;
    const eq = key.indexOf('=');
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq); }
    if (key === 'help' || key === 'h') { opts.help = true; continue; }
    if (key === 'version' || key === 'v') { opts.version = true; continue; }
    if (key === 'week') { opts.week = true; continue; }
    if (key === 'ai') { opts.ai = true; continue; }
    if (key === 'by-author') { opts.byAuthor = true; continue; }
    if (!VALUE_OPTIONS.has(key)) throw new Error(`Unknown option: --${key}`);
    if (value === undefined) { value = argv[++i]; if (value === undefined) throw new Error(`--${key} needs a value`); }
    opts[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
  }
  return opts;
}

const HELP = `weekdigest ${VERSION} — turn last week's git activity into a short, readable digest.

Usage: weekdigest [options]

Range:
  --week                Last complete Monday–Sunday (default)
  --since <N>d | <N>w   From N days/weeks ago until now
  --from <YYYY-MM-DD> [--to <YYYY-MM-DD>]
  --tz <IANA time zone> Time zone for dates (default: system time zone)

Scope:
  --scope me|team       me = only your git user.email commits; team = everyone (default)
  --by-author           Group bullets by author

Output:
  --lang zh|en          Output language (default: en, or config.lang)
  --format md|json      Output format (default: md)
  --ai                  Rewrite bullets with an OpenAI-compatible endpoint
                        (env: WEEGDIGEST_BASE_URL, WEEGDIGEST_API_KEY, WEEGDIGEST_MODEL)
  --model <name>        Model for --ai

Other:
  --repo <path>         Repository path (default: current directory)
  --config <file>       Config file (default: .weekdigest.json in repo root)
  --version, --help
`;

export async function aiRewrite(digest, opts) {
  const apiKey = process.env.WEEKDIGEST_API_KEY;
  if (!apiKey) throw new Error('--ai needs WEEKDIGEST_API_KEY (OpenAI-compatible endpoint)');
  const baseUrl = (opts.baseUrl || process.env.WEEKDIGEST_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = opts.model || process.env.WEEKDIGEST_MODEL || 'gpt-4o-mini';
  const langName = digest.lang.toLowerCase().startsWith('zh') ? 'Traditional Chinese' : 'English';
  const t = labelsFor(digest.lang);
  const facts = {
    range: digest.range.label,
    shipped: digest.shipped.map((c) => ({ subject: c.subject, topic: c.topic, files: c.files.slice(0, 8), author: c.authorName })),
    inProgress: digest.inProgress.map((s) => ({ stage: s.stage, commits: s.commits.map((c) => ({ subject: c.subject, topic: c.topic, files: c.files.slice(0, 8), author: c.authorName })) })),
  };
  const system = `You write a concise weekly development digest from git facts. Use only the supplied facts; never invent work or numbers; never output commit hashes. Output markdown only: a title line "# ${t.title}｜${digest.range.label}", then "## ${t.shipped}" and "## ${t.inProgress}" bullet lists (keep stage subheadings if stages exist). Each bullet is 1-2 short sentences in ${langName}. No preamble, no closing notes.`;
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(facts) }] }),
  });
  if (!response.ok) throw new Error(`AI endpoint returned HTTP ${response.status}`);
  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('AI endpoint returned an empty response');
  return text.trim() + '\n';
}

export async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) { process.stdout.write(HELP); return 0; }
  if (opts.version) { console.log(VERSION); return 0; }

  const repo = path.resolve(opts.repo || process.cwd());
  const inside = git(repo, ['rev-parse', '--is-inside-work-tree'], { allowFail: true });
  if (!inside || inside.trim() !== 'true') throw new Error(`Not a git repository: ${repo}`);

  const config = loadConfig(repo, opts.config);
  const lang = opts.lang || config.lang || 'en';
  const scope = opts.scope || config.scope || 'team';
  if (!['team', 'me', 'contributors'].includes(scope)) throw new Error(`Invalid --scope: ${scope}`);
  const tz = opts.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const range = resolveRange(opts, tz);
  const digest = collectDigest({ repo, config: { ...config, lang }, range, lang, scope });

  if (opts.format === 'json') {
    process.stdout.write(JSON.stringify(digest, null, 2) + '\n');
    return 0;
  }
  if (opts.format !== 'md') throw new Error(`Invalid --format: ${opts.format}`);

  let output = renderMarkdown(digest, { byAuthor: opts.byAuthor === true });
  if (opts.ai) {
    try { output = await aiRewrite(digest, opts); }
    catch (error) { console.error(`weekdigest: --ai fallback: ${error.message}`); }
  }
  process.stdout.write(output);
  return 0;
}
