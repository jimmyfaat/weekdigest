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
--scope me|team|contributors
                           me = only your commits (git user.email, or --author/config authors);
                           team = everyone (default); contributors = same as team, no author labels
--author <email>           Email to count as you with --scope me (repeatable)
--by-author                Group bullets by author
--date-field commit|author Filter by committer date (default) or author date
--lang zh|en               Output language (default: en or config.lang)
--section <name>           Section to include, in order: shipped, inProgress
                           (repeatable; default both)
--format md|json           Output format (default: md)
--ai                       Rewrite with an OpenAI-compatible endpoint
--model <name>             Model for --ai
--repo <path>              Repository path (default: current directory); repeat for multiple repos
--config <file>            Config file (default: .weekdigest.json in repo root)
```

### Multiple repos

Pass `--repo` more than once, or list them in the config, and weekdigest merges everything into one digest, grouped per repo:

```bash
node bin/weekdigest.mjs --week --repo ~/code/api --repo ~/code/web
```

```json
{ "repos": ["../api", "../web"] }
```

Paths in `repos` are relative to the config file. Each repo still reads its own `.weekdigest.json` (unless `--config` is given, which applies to all). In markdown, each repo gets a `### <repo-name>` subheading; with `--format json` the digest has `repos: [...]` plus the merged `shipped` / `inProgress` lists (each commit tagged with `repo`).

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
  "noise": true,
  "authors": ["me@work.com", "me@personal.com"],
  "dateField": "commit",
  "repos": [],
  "sections": ["shipped", "inProgress"],
  "labels": { "title": "Weekdigest", "shipped": "Shipped", "inProgress": "In progress" }
}
```

- `released` — branch(es) that count as shipped. Default `["main", "master"]` (first one found).
- `stages` — environment branches shown as "in progress", highest first. Empty = any branch not merged into released.
- `firstParent` — count shipped commits with `git log --first-parent` (a merge represents the merged feature; avoids double counting). Useful for merge-based flows.
- `ignore` — glob patterns to skip.
- `noise` — filter out merge commits (unless `firstParent`), version bumps, bot authors (default `true`).
- `authors` — emails that count as you with `--scope me`. Empty = `git config user.email`. Use this when you commit under more than one address (work / personal / GitHub noreply).
- `dateField` — `commit` (default) filters by committer date, the way `git log --since` works. `author` filters by author date instead — useful when commits were rebased or cherry-picked into the week and you care when the work was written.
- `repos` — repos to combine (relative to this config file). See [Multiple repos](#multiple-repos).
- `sections` — which sections to print and in what order: `shipped`, `inProgress` (default both).
- `labels` — override any heading text: `title`, `shipped`, `inProgress`, `none`. Handy for a company report title (e.g. `"title": "週報"`).

Cherry-picked commits are matched by patch-id against the released branch and every higher stage, plus the commits shipped in the range (so a copy is still caught when the stage merged the released branch). A cherry-pick from `dev` into `pre` shows only under `pre`, and the same change doesn't show up twice. Note that a cherry-pick resolved with a conflict has a different diff and different patch-id, so it is treated as new work.

Topics come from the conventional-commit scope (`feat(auth): …`) or the first meaningful folder in the file paths. If one topic covers most commits (e.g. every file lives under `coreModule/`), weekdigest steps one folder deeper; if the deeper paths still don't distinguish anything, topics are dropped instead of printing a useless label.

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

See [`docs/SPEC.md`](docs/SPEC.md). Planned: source adapters (GitHub, Jira, Monday, Google Sheets), GitHub Action, presets.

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

見上面英文部分（--week / --since / --from --to / --tz / --scope / --author / --by-author / --date-field / --lang / --section / --format / --ai / --repo / --config）。時間預設跟系統時區；`--tz Asia/Hong_Kong` 可指定。

### 自訂 section / 標題

`--section shipped` / `--section inProgress`（可重複、有次序），或 config `"sections": ["shipped"]`。標題文字用 config `"labels"` 改：`title`、`shipped`、`inProgress`、`none`（例如 `{"title": "週報", "shipped": "完成"}`）。

### 多個 repo

`--repo` 可以俾多次，或者在 config 寫 `"repos": ["../api", "../web"]`（相對 config 檔）。會合併成一份 digest，每個 repo 一個 `### <repo 名>` 小標題；`--format json` 會有 `repos: [...]` 同 merged 嘅 `shipped` / `inProgress`（每條 commit 有 `repo` 欄）。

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
  "noise": true,
  "authors": ["me@work.com", "me@personal.com"],
  "dateField": "commit",
  "repos": [],
  "sections": ["shipped", "inProgress"],
  "labels": { "title": "Weekdigest", "shipped": "Shipped", "inProgress": "In progress" }
}
```

- `released` — 計「已推出」嘅 branch（default `["main","master"]`）。
- `stages` — 環境 branch（顯示「進行中」，由高至低）。留空 = 除 released 以外所有 branch。
- `firstParent` — 用 `git log --first-parent` 計 shipped（merge 用 merge 點代表，唔重複計 feature 內 commits）。
- `ignore` — glob 排除。`noise` — 過濾 merge／version bump／bot（default true）。
- `authors` — `--scope me` 當你係邊個 email（留空就用 `git config user.email`）；多過一個 email 就列晒出嚟。
- `dateField` — `commit`（default，跟 `git log --since` 用 committer date）；`author` 用 author date 計——適合 rebase／cherry-pick 過嘅 commit。
- `repos` — 要合併嘅 repo（相對 config 檔）。
- `sections` — 出邊幾個 section、次序（default `["shipped","inProgress"]`）。`labels` — 改標題文字（`title`、`shipped`、`inProgress`、`none`）。

cherry-pick 用 patch-id 對（對 released、每個更高 stage、同埋 in-range 已推出嘅 commit），同一改動唔會計兩次 —— `dev` cherry-pick 上 `pre` 嘅只會出在 `pre`；stage 甚至 merge 咗 released 都捉得到。注意：因為 conflict 而要改內容嘅 cherry-pick，diff 唔同、patch-id 唔同，會當新工作。

Topic 取自 conventional commit 的 scope（`feat(auth): …`）或路徑第一個有意義的 folder；如果一個 topic 蓋住大部分 commits（例如全部在 `coreModule/` 下），會再落一層 folder；落完都分唔開就索性唔標 topic，唔會印個冇用嘅標籤。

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
