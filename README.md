# weekdigest

**English** | [繁體中文](#繁體中文)

Turn last week's git activity into a short, human-readable weekly digest — one command, local-first, optional AI rewrite.

## Why

Writing a weekly update shouldn't mean scrolling through commits. `weekdigest` reads your repo for a date range and prints a short bullet digest:

- **Shipped** — commits reachable from your released branch (`main` / `master` / whatever you configure).
- **In progress** — commits on other branches (`stages` like `pre`, `dev`, or any unmerged branch).

No account, no SaaS, no code upload. `--ai` is optional.

## Quick start

```bash
# last complete Monday–Sunday, in your local time zone
node bin/weekdigest.mjs --week

# last 7 days in English, grouped by author
node bin/weekdigest.mjs --since 7d --lang en --by-author

# JSON facts instead of markdown
node bin/weekdigest.mjs --week --format json
```

(When published to npm: `npx weekdigest --week`.)

## Options

```
--week                     Last complete Monday–Sunday (default)
--since <N>d | <N>w        From N days/weeks ago until now
--from YYYY-MM-DD [--to YYYY-MM-DD]
--tz <IANA zone>           Time zone for dates (default: system time zone)
--scope me|team            me = only your git user.email commits; team = everyone (default)
--by-author                Group bullets by author
--lang zh|en               Output language (default: en or config.lang)
--format md|json           Output format (default: md)
--ai                       Rewrite with an OpenAI-compatible endpoint
--model <name>             Model for --ai
--repo <path>              Repository path (default: current directory)
--config <file>            Config file (default: .weekdigest.json in repo root)
```

### AI mode

`--ai` uses any OpenAI-compatible endpoint:

```bash
WEEKDIGEST_BASE_URL=https://api.openai.com/v1 \
WEEKDIGEST_API_KEY=sk-... \
WEEKDIGEST_MODEL=gpt-4o-mini \
node bin/weekdigest.mjs --week --ai
```

The model only sees the collected facts (subjects, topics, file paths, authors) and is told not to invent work or print hashes. If the call fails, weekdigest falls back to the deterministic template.

## Config: `.weekdigest.json`

```json
{
  "released": ["main"],
  "stages": ["pre", "dev"],
  "firstParent": false,
  "ignore": ["vendor/**"],
  "lang": "en",
  "scope": "team",
  "noise": true
}
```

- `released` — branch(es) that count as shipped. Default `["main", "master"]` (first one found).
- `stages` — environment branches shown as "in progress", highest first. Empty = any branch not merged into released.
- `firstParent` — count shipped commits with `git log --first-parent` (a merge represents the merged feature; avoids double counting). Useful for merge-based flows.
- `ignore` — glob patterns to skip.
- `noise` — filter out merge commits (unless `firstParent`), version bumps, bot authors (default `true`).

Cherry-picked commits are matched by patch-id (`git cherry`), so the same change doesn't show up twice.

### Example profile (branch-flow: feature → dev → pre → master, cherry-picks)

```json
{ "released": ["master"], "stages": ["pre", "dev"], "firstParent": true }
```

## Output

Sample (`--lang en`, with `stages: ["pre", "dev"]` configured):

```markdown
# Weekdigest｜2026-12-14 → 2026-12-20

## Shipped
- **auth**: add login rate limiting
- **auth**: rotate refresh tokens on password change
- **ui**: fix button spacing in form builder
- **billing**: show invoice status on account page

## In progress
### pre
- **auth**: refresh-token rotation
### dev
- **ui**: new settings layout
- **billing**: retry failed webhook deliveries
```

`--lang zh` labels: `## 已推出`, `## 進行中`.

With `--by-author`:

```markdown
## Shipped
**Alice**
- **auth**: add login rate limiting
**Bob**
- **ui**: fix button spacing in form builder
```

`--format json` (fields per commit: `hash`, `authorName`, `authorEmail`, `authorDate`, `commitDate`, `subject`, `body`, `files`, `topic`, `filtered`, `filterReason`):

```json
{
  "version": "0.1.0",
  "range": { "label": "2026-12-14 → 2026-12-20", "from": "…", "to": "…" },
  "releasedRef": "main",
  "shipped": [ { "hash": "…", "subject": "add login rate limiting", "topic": "auth", "files": ["src/auth/login.ts"] } ],
  "inProgress": [ { "stage": "pre", "commits": [] } ],
  "filteredCount": 2
}
```

`--ai` replaces the plain bullets with model-written 1–2 sentence bullets (same sections, same language, no hashes).

## Spec / roadmap

See [`docs/SPEC.md`](docs/SPEC.md). Planned: source adapters (GitHub, Jira, Monday, Google Sheets), multi-repo, GitHub Action, presets.

## License

MIT

---

## 繁體中文

用一個 command，將「上星期做過嘅嘢」由 Git 變成一份人睇得明嘅摘要——local-first，AI 改寫係 optional。

### 為何

寫週報唔應該係自己翻 commits。`weekdigest` 會掃你個 repo 一段時間範圍，出簡短 bullets：

- **已推出** — 由 released branch（`main`／`master` 或你 config 嘅）reachable 嘅 commits。
- **進行中** — 其他 branch（`stages` 如 `pre`、`dev`，或任何未 merge branch）嘅 commits。

唔使 account、唔使 SaaS、唔使上傳 code。

### 快速開始

```bash
# 上一個完整星期一至日（跟系統時區）
node bin/weekdigest.mjs --week

# 可選：英文、按作者分組
node bin/weekdigest.mjs --since 7d --lang en --by-author

# 要 raw JSON facts
node bin/weekdigest.mjs --week --format json
```

### 選項

見上面英文部分（--week / --since / --from --to / --tz / --scope / --by-author / --lang / --format / --ai / --repo / --config）。時間預設跟系統時區；`--tz Asia/Hong_Kong` 可指定。

### AI 模式

`--ai` 支援任何 OpenAI-compatible endpoint（`WEEKDIGEST_BASE_URL`、`WEEKDIGEST_API_KEY`、`WEEKDIGEST_MODEL`）。Model 只會收到 collected facts，唔准發明、唔准出 hash；失敗會 fallback 去 deterministic template。

### 設定 `.weekdigest.json`

```json
{
  "released": ["main"],
  "stages": ["pre", "dev"],
  "firstParent": false,
  "ignore": ["vendor/**"],
  "lang": "en",
  "scope": "team",
  "noise": true
}
```

- `released` — 計「已推出」嘅 branch（default `["main","master"]`）。
- `stages` — 環境 branch（顯示「進行中」，由高至低）。留空 = 除 released 以外所有 branch。
- `firstParent` — 用 `git log --first-parent` 計 shipped（merge 用 merge 點代表，唔重複計 feature 內 commits）。
- `ignore` — glob 排除。`noise` — 過濾 merge／version bump／bot（default true）。

cherry-pick 用 patch-id（`git cherry`）對，同一改動唔會計兩次。

### 輸出

```markdown
# Weekdigest 週報｜2026-12-14 → 2026-12-20

## 已推出
- **auth**: 加 login rate limiting
- **auth**: password 改完即刻 rotate refresh token
- **ui**: 修正 form builder 按鈕間距
- **billing**: 帳戶頁顯示 invoice 狀態

## 進行中
### pre
- **auth**: refresh-token rotation
### dev
- **ui**: 新版設定頁 layout
- **billing**: retry 失敗嘅 webhook
```

英文版係 `## Shipped` / `## In progress`；`--by-author` 會加作者名分組；`--format json` 出 raw facts。

### 規格

見 [`docs/SPEC.md`](docs/SPEC.md)。
