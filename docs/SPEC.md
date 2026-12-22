# weekdigest — SPEC v0.1

`weekdigest` — 一個 command，將「上星期做過嘅嘢」由 Git 變成一份人睇得明嘅摘要。

## 目的
每星期要寫週報／standup update 嘅人（developer、team lead、open-source maintainer）要自己翻 commits 再寫成文字。`weekdigest` 幫你掃 repo、收集一星期嘅工作、分好組，輸出簡短易讀嘅 bullets；可選用 LLM 改寫成人話。

## 用戶同 scope（`--scope`）
- `me` — 只計 `git config user.email` 嘅 commits（developer 自己嘅週報）。
- `team`（default）— 全部作者嘅 commits；可加 `--by-author` 分人小計（team lead）。
- `contributors` — 唔標作者，只按功能列（OSS 維護者）。

## 輸入
- Repo：`--repo <path>`（default 當前目錄）。
- 時間：
  - `--week` — 上一個完整星期一至日（用該時區計）。
  - `--since 7d` 或 `--from YYYY-MM-DD --to YYYY-MM-DD`（inclusive）。
  - `--tz <IANA zone>` — default = 系統 local timezone。
- Config：`--config <.weekdigest.json>` 或自動讀 repo root 嘅 `.weekdigest.json`。

## Config（`.weekdigest.json`）
```json
{
  "released": ["main"],
  "stages": [],
  "firstParent": false,
  "ignore": [],
  "lang": "en",
  "scope": "team",
  "noise": true
}
```
- `released`：已上線嘅 refs（default `["main"]`，冇 main 用 `["master"]`）。
- `stages`：環境 branch 名（順序由高到低，例如 `["pre", "dev"]`）；可用嚟標「進行中（pre／dev）」。
- `firstParent`：用 `git log --first-parent` 計 released commits（merge 用 merge point 代表，唔重複計 feature 內 commits）。OKA 例子：
  ```json
  { "released": ["master"], "stages": ["pre", "dev"], "firstParent": true }
  ```
- `ignore`：glob 排除。`noise`：過濾 merge／version bump／bot commits（default true）。

## 語意
- **已推出 (shipped)**：reachable from `released` ref 嘅 commits（`firstParent` 如 config）。
- **進行中 (in progress)**：其他 refs（`stages` 同名）上、未入 released 嘅 commits；按 stage 標。
- **Cherry-pick 對應**：用 patch-id（`git patch-id`／`git cherry`）對；同一 patch 唔重複計。
- 過濾：merge commits、version bump、dependabot／bot、config `ignore`。
- 分組：按路徑／模組（topic），唔逐條 commit 列。

## 輸出
- Default `--format md`：
  ```markdown
  # Weekdigest｜2026-12-14 → 2026-12-20

  ## 已推出
  - <1–2 句，人睇得明，唔列 hash>

  ## 進行中
  - <1–2 句>
  ```
  `--lang en` → `Shipped` / `In progress`。
- `--format json`：facts（commits、groups、refs、range、config、coverage）。

## AI（optional）
- `--ai`：將 facts 改寫成 1–2 句 bullets（同 `--lang` 一致）。
- Provider：OpenAI-compatible endpoint：`WEEKDIGEST_BASE_URL`、`WEEKDIGEST_API_KEY`、`--model`（default 可用 env 設定）。
- 規則：只可以用提供嘅 facts，唔准發明；唔輸 commit hash；同語言輸出。
- 冇 `--ai`：deterministic template（subject + paths）。

## 非目標（v0.1）
- Web UI、SaaS、account、cloud storage。
- 多來源 adapter（GitHub PR／Jira／Monday／Google Sheet）→ 留 v0.2。
- Multi-repo（v0.1 一個 repo；可多次跑）。

## Roadmap
- v0.2：source adapters（interface `{ name, collect(range) → items }`）、GitHub Action、multi-repo。
- v0.3：template／自訂 section、team config presets（trunk／gitflow／oka-like）。

## v0.1 完成標準
- `npx weekdigest --week` 喺任何普通 git repo 出到 md。
- Tests：range／branch semantics／patch-id／noise／scope／lang。
- `README.md`（英文+中文同一檔，anchor links）。
- npm package `weekdigest`（public）。
