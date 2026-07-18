# Document Format Specification

This file is the contract for the output document. Every structural element below is mandatory unless marked optional. Examples use an invented project ("acme-sync", a desktop file-sync app) — substitute the real repository's content; never copy the example text. Examples are deliberately rendered in a mix of English and Simplified Chinese to show both an English and a non-English target: when generating, re-render **every** scaffold string into the actual target language per [§10](#10-localized-scaffold-strings) — never let an example's language leak into a document written in a different language.

## Table of contents

1. [Document header](#1-document-header)
2. [Table of contents block](#2-table-of-contents-block)
3. [Section anatomy](#3-section-anatomy)
4. [Citations](#4-citations)
5. [Diagrams](#5-diagrams)
6. [Tables](#6-tables)
7. [Code walkthrough format](#7-code-walkthrough-format)
8. [Note blocks](#8-note-blocks)
9. [Glossary format](#9-glossary-format)
10. [Localized scaffold strings](#10-localized-scaffold-strings)
11. [Minimal skeleton](#11-minimal-skeleton)

---

## 1. Document header

The document opens with a title and a blockquote of provenance metadata. Readers use this to judge staleness, so it must be honest:

```markdown
# Acme-Sync — Project State Documentation

> Generated: 2024-01-15 | Code baseline: commit `abc1234` (branch `main`)
> Scope: whole repository | Depth: standard (line-by-line walkthroughs of 4 core files)
> Produced by AI from a file-by-file read of the current source; all line numbers refer to the baseline commit above.
> Known gaps: `legacy/` not covered (no source files, historical build artifacts only).
```

Required fields: generation date, baseline commit (+ branch), scope, depth, and **known gaps** (omit the gaps line only if there are none). Add a warning line if any part of the document was written against a different commit. If the codebase has no version control, replace the baseline field with an explicit statement that no VCS baseline exists and the generation date is the reference point — never leave the field silently absent.

## 2. Table of contents block

Numbered, two levels deep, every entry an anchor link. Anchors are ASCII and language-independent: top-level sections `#sec-N`, subsections `#sec-N-M`.

```markdown
## 目录

- [1 Overview（总览）](#sec-1)
  - [1.1 功能与能力](#sec-1-1)
  - [1.2 环境要求与安装](#sec-1-2)
- [2 Architecture（架构）](#sec-2)
  - [2.1 进程结构](#sec-2-1)
  - [2.2 同步引擎与 UI 的通信](#sec-2-2)
- ...
- [8 Glossary（术语表）](#sec-8)

---
```

Section titles may keep a short English keyword alongside the translation when it aids grep-ability (as above); this is optional and should follow the target language's comfort with mixed script.

## 3. Section anatomy

Every top-level section (and any subsection that draws on its own distinct file set) follows this shape, in order:

````markdown
<a id="sec-3"></a>

## 3 同步引擎（Sync Engine）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [src/engine/sync-loop.ts](src/engine/sync-loop.ts)
- [src/engine/diff.ts](src/engine/diff.ts)
- [src/engine/conflict.ts](src/engine/conflict.ts)

</details>

同步引擎负责……（导语：本节讲什么、与哪些其他节相关）
详见 [冲突解决策略](#sec-3-2)；数据落盘见 [5 数据模型](#sec-5)。

**Sources:** `src/engine/sync-loop.ts:1-40`, `README.md:22-31`

---

<a id="sec-3-1"></a>

### 3.1 主循环

（正文：带引用的段落、图、表……）

**Sources:** `src/engine/sync-loop.ts:55-120`

---
````

Rules:

- The `<a id>` anchor precedes the heading, separated by a blank line.
- By default **every numbered TOC entry** — top-level section and subsection alike — gets its own `<details>` block listing every file read for it, as repo-relative Markdown links (this mirrors DeepWiki's page-per-entry model). A subsection may omit the block only when it draws purely on files already listed by its parent.
- The opening prose orients the reader and cross-links sibling sections that cover adjacent ground (`详见 [X](#sec-N)` / "see [X](#sec-N)"). In-body cross-links always use the `#sec-N` anchors — never bare `#3.1`-style references, which do not resolve in a single merged file.
- Within a numbered section, organize the body under **unnumbered** `###`/`####` headings (no anchors, not in the TOC); a conventional opener is "Purpose and scope". Most of the document's Sources footers live under these blocks.
- Each subsection and each unnumbered body block ends with a **Sources:** line listing the citations that back it (comma-separated, backticked `path:lines`). Render the label bold with the colon inside — `**Sources:**` — identically everywhere (localized per §10).
- Optional: a top-level section with subsections may close its intro with a short preview per child (2–3 sentences + link + **Sources:** line) before the first child begins — useful for navigation in long documents.
- Numbered subsections use `###` headings. (Deliberate deviation: DeepWiki renders each numbered entry as a standalone page with `##`; in one merged file, `###` nesting under the `##` section is the natural outline.)
- `---` separates page-level units. Don't put one between every paragraph.

## 4. Citations

- Inline form: backticked `` `path/to/file.ext:12-34` `` immediately after the claim it supports, inside the sentence or at the end of the bullet.
- Cite symbol + location where possible, backticking the symbol and the location separately: the `processQueue` function `src/engine/sync-loop.ts:88-131`.
- Ranges over single lines; whole-file citations (`:1-207`) only for genuinely file-level claims.
- Config/CI files are citable like code: `` `.github/workflows/release.yml:41-58` ``.
- A fact repeated in several sections is cited in each — readers land on sections directly via the TOC.

## 5. Diagrams

Mermaid only. Choose the diagram type by what is being shown; a document of this kind typically carries many diagrams (often one or more per section) because structure communicates faster than prose:

| Content | Type |
|---|---|
| Component/process structure, dataflow | `graph TB` / `graph LR` |
| Multi-process, IPC, async, network interactions over time | `sequenceDiagram` |
| Database schema, entity relations | `erDiagram` |
| Lifecycle, status transitions | `stateDiagram-v2` |
| Type/class hierarchies, entity fields | `classDiagram` |
| Branching decision logic | `flowchart TD` |

Conventions:

- Node labels name **real code entities** — file paths, function names, config keys — optionally with a human label, so the diagram doubles as a source map:

  ```mermaid
  graph TB
      Main["应用主进程<br/>src/app/main.ts"]
      Engine["同步引擎 syncLoop()<br/>src/engine/sync-loop.ts"]
      DB[("本地数据库<br/>src/db/storage.ts")]

      Main -->|"IPC: sync:start"| Engine
      Engine -->|"saveSyncRecord()"| DB
  ```

- Always double-quote labels (mandatory when they contain non-ASCII, spaces, or `()`); node **ids** stay ASCII.
- Use `subgraph "…"` to group by process/package boundary.
- Every diagram is followed by a **Sources:** line citing the files it depicts.
- Give sequence diagrams `participant` declarations with real module names.

## 6. Tables

Use tables for enumerable facts: config keys (key / type / default / effect / citation), enum values (value / meaning / citation), CLI commands, environment variables, platform matrices. Keep explanation in surrounding prose; cells stay short. Include a citation column or a `Sources:` line under the table.

## 7. Code walkthrough format

A walkthrough is a numbered subsection titled with the file it reads, e.g. `### 3.3 逐行解读：src/engine/sync-loop.ts`. (This element is a deliberate extension beyond what DeepWiki natively emits.) Body pattern, repeated through the file in source order:

````markdown
**第 12–24 行 —— 启动守卫**

```typescript
12  if (state.running) {
13    logger.warn('sync already in progress, skip')
14    return
15  }
16  state.running = true
...
```

这段是重入保护：`state.running` 在模块级闭包中……之所以不用锁而用布尔标志，
是因为整个引擎运行在单个事件循环上……（解释不显然的部分：不变量、边界情况、
为什么这样写；不要复述代码字面意思。）
````

- Fragment headers give the line range and a micro-title in the target language.
- Line numbers prefix each quoted line so fragments stay checkable against source.
- Quote verbatim, original comments included. `...` may elide mechanical stretches *within* a fragment, but the walkthrough as a whole must not skip the difficult parts of the file/function it covers.
- End the walkthrough with a short "整体脉络" / "big picture" paragraph tying the fragments together.

## 8. Note blocks

Discrepancies, dead code, traps, and doc-vs-code conflicts go in bold-labelled blockquotes so they can't be mistaken for normal description:

```markdown
> **注 —— 未接线的配置**：`config/proxy.yml` 声明了同步流量的代理地址，但没有任何
> 代码读取它 `src/engine/transport.ts:1-60`（实际连接始终直连服务器）。这是一段
> 死配置，勿与真实网络路径混淆。
```

Use them for: dead/unwired code, README-vs-code conflicts, suspected bugs (label as suspicion, cite evidence), platform-specific behavior, security-relevant caveats.

## 9. Glossary format

Final section, four parts:

````markdown
<a id="sec-8"></a>

## 8 术语表（Glossary）

<details>
<summary>相关源文件</summary>
...（本节引用过的所有文件）
</details>

本节整理项目专有名词、领域概念与代码实体的对应关系。

### 1. 领域概念

#### 增量同步（Delta Sync）
仅传输文件变化块的同步模式……
- **实现**：`computeDelta()` `src/engine/diff.ts:40-88`
- **数据流**：变化块经 `chunkQueue` 送入上传器 `src/engine/upload.ts:12-30`

### 2. 技术术语与代码实体

#### 冲突副本（ConflictCopy）
两端同时修改时生成的带后缀副本文件……
- **命名规则**：`buildConflictName()` `src/engine/conflict.ts:15-27`

### 3. 概念—代码映射图

#### 从自然语言到代码实体（同步流程）

```mermaid
graph TD
    subgraph "自然语言空间"
        A["开始同步"]
        B["检测冲突"]
    end
    subgraph "代码实体空间"
        A1["syncLoop()"]
        B1["detectConflict()"]
        B2["ConflictCopy"]
    end
    A --- A1
    B --- B1
    B --- B2
```
**Sources:** `src/engine/sync-loop.ts:55-60`, `src/engine/conflict.ts:1-30`

### 4. 缩写对照表

| 缩写 | 全称 | 项目内含义 | 代码位置 |
| :--- | :--- | :--- | :--- |
| **IPC** | Inter-Process Communication | 应用主进程与同步引擎间通信 | `src/app/ipc.ts:1-20` |
````

Every glossary entry carries at least one code pointer — a definition without a pointer belongs in a dictionary, not here.

The glossary's four parts are a fixed internal structure, not navigable sections: they use plain `### 1. …`–`### 4. …` headings with **no** `#sec-N-M` anchors, and the glossary appears in the TOC as a single entry. This is the one sanctioned exception to the N.M numbering convention.

## 10. Localized scaffold strings

The recurring scaffold strings are written in the target language. Canonical renderings for the most common languages (translate naturally for others; keep **Sources:** rendering consistent within one document):

| English | 简体中文 | 繁體中文 | 日本語 |
|---|---|---|---|
| Table of contents | 目录 | 目錄 | 目次 |
| Relevant source files | 相关源文件 | 相關原始碼檔案 | 関連ソースファイル |
| The following files were used as context for generating this wiki page: | 本页内容基于以下源文件生成： | 本頁內容基於以下原始碼檔案生成： | このページは以下のソースファイルに基づいて生成されています： |
| Sources: | 来源： | 來源： | 出典： |
| Note | 注 | 註 | 注記 |
| Generated | 生成时间 | 生成時間 | 生成日 |
| Code baseline | 代码基线 | 程式碼基線 | コードベースライン |
| Scope | 范围 | 範圍 | 範囲 |
| Depth | 深度 | 深度 | 深度 |
| Known gaps | 已知空白 | 已知空白 | 既知の空白 |
| Purpose and scope | 目的与范围 | 目的與範圍 | 目的と範囲 |
| Line-by-line walkthrough | 逐行解读 | 逐行解讀 | 逐行解説 |
| Lines N–M — (fragment header) | 第 N–M 行 —— | 第 N–M 行 —— | N–M 行目 —— |
| Big picture (walkthrough closer) | 整体脉络 | 整體脈絡 | 全体の脈絡 |
| Glossary | 术语表 | 術語表 | 用語集 |
| Domain concepts | 领域概念 | 領域概念 | ドメイン概念 |
| Technical terms & code entities | 技术术语与代码实体 | 技術術語與程式碼實體 | 技術用語とコード実体 |
| Concept → code mapping diagrams | 概念—代码映射图 | 概念—程式碼對應圖 | 概念—コード対応図 |
| Abbreviations | 缩写对照表 | 縮寫對照表 | 略語対照表 |

(`Sources:` may also stay in English in CJK documents if the user's ecosystem prefers it — pick once, apply everywhere.)

## 11. Minimal skeleton

The assembled shape of the whole document:

```markdown
# <项目名> 项目现状文档
> （provenance header）
---
## 目录
- [1 …](#sec-1) …
---
<a id="sec-1"></a>
## 1 Overview（总览）
<details>…</details>
（prose + citations + diagram）
**Sources:** …
---
<a id="sec-1-1"></a>
### 1.1 …
…
---
<a id="sec-2"></a>
## 2 Architecture（架构）
…
---
（…one section per subsystem, config, data models, UI, dev guide…）
---
<a id="sec-N"></a>
## N 术语表（Glossary）
（4 parts as §9）
```
