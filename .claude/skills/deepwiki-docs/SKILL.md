---
name: deepwiki-docs
description: Generate a DeepWiki-style "project state" document for any codebase — a single self-contained wiki covering overview, architecture, per-subsystem deep dives, line-level code walkthroughs, source cross-references, and a glossary, in whatever natural language the user wants (English, 简体中文, 繁體中文, 日本語, …). Use this skill whenever the user asks to document the current state of a repository, explain or map out a codebase, produce a wiki / architecture doc / onboarding doc / knowledge base for the code, or says things like "解读代码现状", "生成代码文档", "整理这个仓库", "帮我梳理项目结构", "コードベースをドキュメント化して", "document this repo", "make a DeepWiki for this project" — even if they don't use the word "documentation".
---

# DeepWiki-style Codebase Documentation

Produce a single Markdown document that captures the **current state** of a repository the way DeepWiki does: every claim is backed by a `path:line` citation into real source, every section declares which files it was derived from, diagrams map concepts to code entities, and a glossary bridges domain language to identifiers. The document must be trustworthy enough that another AI agent (or a new team member) can navigate the codebase from it alone.

The document always contains five content pillars, whatever the repository is:

1. **Overview** — what the project is, for whom, core capabilities, tech stack.
2. **Module breakdown** — architecture and one deep-dive section per major subsystem.
3. **Code walkthroughs** — line-level reading of the most load-bearing files (entry points, core loops, key algorithms).
4. **Source cross-references** — inline `path:line` citations, per-section "Relevant source files" blocks, "Sources:" footers, and natural-language→code-entity mapping diagrams.
5. **Glossary** — domain concepts, technical terms, abbreviations, each with code pointers.

The exact output format lives in [references/document-template.md](references/document-template.md). Read it **before writing any section** — the value of this skill is format discipline, and the template is the contract.

## Step 0 — Fix the parameters

Resolve these before reading any code. Take them from the user's request when stated; otherwise use the defaults. Only ask when the choice genuinely changes the deliverable and cannot be inferred.

| Parameter | How to resolve |
|---|---|
| **Output language** | Whatever the user asked for. If unstated, use the language of the user's request. All prose, headings, table headers and diagram annotations go in this language (see "Language rules" below). |
| **Output path** | User-specified, else `docs/<repo-name>-deepwiki.md` at the repo root (derive `<repo-name>` from the directory or package manifest). |
| **Scope** | Whole repository by default; a subdirectory/package if the user names one. |
| **Depth** | Default: full document with walkthroughs for the 3–6 most load-bearing files. "quick"/"简版": skip walkthrough subsections, keep everything else. "exhaustive"/"深入": walkthroughs for every subsystem's core file. |
| **Baseline commit** | `git rev-parse --short HEAD` if a git repo; if the codebase has no version control, state that explicitly in the header and anchor to the generation date instead. Recorded so future readers can detect drift. |

## Step 1 — Survey the repository

Goal: know what exists before deciding what to write. Do not write any document content in this step.

- Read the README(s), the root package/build manifest (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `pom.xml`, …), workspace/monorepo config, CI workflows, and any existing `CONTRIBUTING`/`CLAUDE.md`/`AGENTS.md`-style docs.
- Map the directory tree 2–3 levels deep. Identify module boundaries: workspace packages, top-level source directories, service folders — whatever unit the repo itself uses.
- Find the entry points: `main`/`bin` fields, scripts in the manifest, `Dockerfile`/`Procfile` commands, desktop-app main/UI process entry modules, CLI executables.
- Note the cross-cutting systems that get their own sections if present: configuration loading, persistence/data models, IPC or messaging, background jobs/daemons, UI layer, plugin system, build/release pipeline.
- Record for each candidate module: its purpose (one line), its key files, and which other modules it talks to. This inventory drives Step 2.

For a large repository, fan this out: one explore subagent per top-level module, each returning the inventory record above. Keep the synthesis — the module map — in the main context.

## Step 2 — Design the table of contents

Derive the section list from the inventory; never force the repo into a fixed outline. A reliable shape (adapt freely):

1. Overview (features/capabilities, requirements & installation)
2. Architecture (process/runtime structure, communication, persistence, build & release — as subsections)
3. …N. One numbered section per major functional subsystem, in order of importance
4. Configuration system (if nontrivial)
5. Data models and persistence (if there is a schema/ORM/storage layer)
6. User interface components (if there is a UI)
7. Development guide (setup, project structure, tooling)
8. Glossary (always last, always present)

Rules of thumb: a subsystem earns its own top-level section when it has an independent lifecycle or entry point; it becomes a subsection of Architecture when it only supports other subsystems. Sections get `#sec-N` / `#sec-N-M` anchors (ASCII, language-independent — see template). Aim for 8–12 top-level sections; merge rather than pad.

Choose the walkthrough target files now too (count per the depth parameter, selection criteria in Step 4) and reserve a numbered subsection for each inside its owning section — e.g. "3.3 逐行解读：src/engine/sync-loop.ts". Reserving them in the TOC means every walkthrough has its anchor from the start and gets written in place during Step 3, never retrofitted into an already-written section.

Write the document header and full TOC to the output file now. From here on the file grows section by section — never hold the whole document in memory.

## Step 3 — Deep-read and write, section by section

For each section, in TOC order:

1. **Read the actual source files first.** Every file the section will cite must be read in the current working tree during this documentation run. Never cite from memory, from the README's description, or from an older commit — this is the single biggest source of rot in generated wikis (line drift, renamed functions, removed features).
2. Write the section following the template: anchor → `<details>` relevant-source-files block → prose with inline citations → diagrams/tables where structure beats prose → `Sources:` footer per subsection. Walkthrough subsections reserved in Step 2 are written here, in place, as part of their owning section (content rules in Step 4).
3. Append it to the output file.

Citation discipline (these rules are what make the document trustworthy):

- Cite as `path/to/file.ext:START-END` (or `:LINE`). The line numbers must come from the file as you just read it.
- Prefer citing a named symbol *and* its lines — "the `RunScheduler` function `pkg/scheduler/loop.go:88-131`" — so the reference survives moderate drift.
- Every paragraph that states a fact about the code carries at least one citation. A paragraph with zero citations is either an intro/transition or a smell.
- When the code contradicts the README or comments, document what the **code** does and note the discrepancy in a `> **Note**` block. When something looks like dead code or an unwired config, say so explicitly — silently omitting it is how readers get misled.
- Confirm that cited lines are **live** code before describing them as behavior: a commented-out block, a config key nothing reads, a permanently-false branch, an unused export. Presenting dead code as a working feature is the classic failure mode of generated wikis; such findings belong in a `> **Note**` block, described as dead.
- Never invent: no API that isn't in the source, no config key you didn't see, no behavior you inferred but didn't verify. If genuinely uncertain, mark it ("appears to", plus the citation to what you did see) rather than asserting.

Diagrams: use Mermaid, matched to the content — `graph TB/LR` for structure and dataflow, `sequenceDiagram` for multi-process/async interactions, `erDiagram` for schemas, `stateDiagram-v2` for lifecycles, `classDiagram` for type hierarchies. Node labels should name real code entities (file paths, function names) so the diagram doubles as a source map. Always quote labels: `A["设置页面 SettingsPage"]`.

For large repositories, parallelize: one subagent per section, each given the module inventory, the resolved Step 0 parameters (language, depth, baseline commit), the template path, and the citation rules, each returning a complete section. Then do the merge yourself — subagents don't see each other's cross-references.

## Step 4 — Code walkthroughs

Honor the depth parameter from Step 0: quick mode has no walkthroughs at all; exhaustive mode gives every subsystem's core file one. Targets and their subsections were fixed in Step 2 and are written in place during Step 3 — this step defines how to pick targets and what a walkthrough contains. (Walkthroughs are a deliberate extension beyond what DeepWiki natively emits; line-level reading is where a generated document earns the most trust.)

The "line-by-line" pillar means *depth on the files that matter*, not commentary on every file. Choose the files where behavior is decided: the main loop, the scheduler, the filter pipeline, the IPC dispatcher, the core algorithm. Within each walkthrough subsection:

- Quote the code in short numbered fragments (5–25 lines each) in its own language fence, in source order.
- After each fragment, explain what those lines do **and why** — the invariant maintained, the edge case handled, the reason for the ordering. Restating the code in prose is worthless; the walkthrough earns its length by explaining what is not obvious from reading.
- Cover the whole file or the whole function you committed to — a walkthrough that silently skips the hard middle part is worse than none.
- Keep quoted fragments verbatim, including comments in their original language.

## Step 5 — Glossary

Always the final section. Four parts (see template for exact format):

1. **Domain concepts** — the project's business/user-facing notions, each defined and pointed at its implementing code.
2. **Technical terms & code entities** — project-specific mechanisms (process models, change-log systems, plugin hooks…), each with the identifiers that implement it.
3. **Natural-language → code-entity mapping diagrams** — Mermaid graphs pairing user-language phrases ("start sync", "resolve conflict") with the functions/enums/tables that realize them. These are the fastest orientation tool the document offers; build one per major subsystem.
4. **Abbreviations table** — abbreviation, full term, project context, code pointer.

Collect glossary candidates *while writing Steps 3–4* (keep a running list) rather than rediscovering them at the end.

## Language rules

The document is written entirely in the target language, with these invariants regardless of language:

- **Verbatim, never translated:** identifiers, file paths, CLI commands, config keys, log strings, code snippets, mermaid node ids.
- **First mention of a translatable domain term:** give the translation and the original together — e.g. in Japanese output: 「デーモン（Daemon）」; in English output for a Chinese-domain project: "Instant Upload (秒传)". Afterwards use the target-language form consistently.
- **Project-native terms stay attached:** if the codebase's own domain vocabulary is in another language (Chinese product names, Japanese business terms), keep the native term next to the translation everywhere it names a section or feature — readers must be able to grep the codebase with it.
- **Anchors and ids stay ASCII** (`#sec-3`, mermaid node ids) so links work identically in every language.
- Mermaid labels containing non-ASCII text must be double-quoted.
- Dates, number formatting, and typography follow the target language's conventions (e.g. 全角 punctuation for Chinese/Japanese prose).

## Step 6 — Verify before delivering

A generated wiki that is 95% right and silently 5% wrong is dangerous. Spend the last pass on:

1. **Citation spot-check:** sample ≥10 citations across different sections (or all of them, if few); re-open each file at the cited lines and confirm the claim. Fix or soften anything that doesn't hold.
2. **Link integrity:** every TOC entry resolves to an existing `<a id>`; every cross-section link points at a real anchor.
3. **Mermaid validity:** each diagram parses (balanced quotes/brackets, valid diagram-type header); non-ASCII labels quoted.
4. **Coverage check:** ask "which module, config file, or entry point found in Step 1 appears nowhere in the document?" — either add it or consciously note the omission in the header.
5. **Header honesty:** the header records the baseline commit, generation date, scope, and any known gaps.

For large documents, run the spot-check and coverage check as independent subagents prompted to *refute* the document — they find what the author-context cannot.
