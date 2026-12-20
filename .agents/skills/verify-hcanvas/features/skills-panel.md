# Skills panel and Skills guide

The Skills sidebar scans the global and project skill roots, shows each skill's
description and invocation mode, and opens a dedicated Skills guide document
with a copyable maintenance CLI. It is a read/inspection surface: a verification
run must not install, edit or delete the user's skills.

## Sub-features

- `skills-scan` combines global `~/.agents/skills` and project
  `.agents/skills`, shows a per-section count on the workspace nav
  (`.workspace-nav-count`), and reports duplicates/diagnostics.
- `skills-list` groups skills by root, shows name/description and a badge for
  automatic vs manual-only invocation; expanding a `.skill-item` shows usage,
  dependencies and path.
- `skills-guide` opens the dedicated Notebook-format guide from
  `[data-skill-open-guide]`; the guide is not listed in Documents and has its own
  Agent CLI section with exactly one copy button, `#copySkillsGuideCliBtn`.
- `skills-cli` copies `hcanvas skills guide --workspace <workspace> --pretty`
  and returns a payload with `kind: "hcanvas-skills-guide"`, coverage and
  maintenance instructions.
- `skills-refresh` re-scans the roots after skill changes; the canonical E2E
  covers the current read paths.

## How to get to it (user POV)

- Click **Skills** (`[data-sidebar-target="skills"]`) in the left workspace
  navigator (the section before Git); the panel is `#skillsPanel`.
- Expand a `#skillsPanel .skill-item` with its `summary` to read details.
- Click the guide card `[data-skill-open-guide]` to open the Skills guide; read
  the guide in `.notebook-host` and copy the CLI from `#copySkillsGuideCliBtn`.
- In a terminal: `node bin/hcanvas.js skills list --workspace <dir>` and
  `node bin/hcanvas.js skills guide --workspace <dir> --pretty`.

## Driving it with verify-hcanvas

Preconditions:

- For a deterministic proof use the canonical suite
  `npm run test:hcanvas:skills:e2e`. It creates an isolated home and project with
  exactly three skills (`auto-demo`, `manual-demo` global; `project-demo`
  project), overrides `HOME`/`USERPROFILE` plus `HCANVAS_CONFIG_HOME`,
  `HCANVAS_HOME` and `HADAMARD_HOME`, seeds a project workspace, starts
  `serve --workspace <project>/.hcanvas --port 0`, then drives Chromium.
  Require exit code 0 and the final `Hcanvas Skills UI E2E passed` line.
- For the helper-seeded instance, first launch and doctor a fresh run:

  ```bash
  RUN=skills-proof
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs launch --run-id "$RUN" --seed git
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor --run-id "$RUN"
  ```

  The helper isolates `HCANVAS_*` but **not** `HOME`, so the Skills list also
  includes the machine's real global skills. In this mode assert count > 0 and
  specific project skills only; do not hardcode `3`.

- **Open Skills.** With Playwright at a 1500×1000 viewport, navigate to
  `session.url`, click `[data-sidebar-target="skills"]`, and wait for
  `#skillsPanel .skill-item` to be visible. Read the nav's
  `.workspace-nav-count`; in the canonical E2E it must equal `3` and the panel
  must contain `auto-demo`, `manual-demo` and `project-demo`. Screenshot the
  panel.
- **Expand a skill.** Click the first `#skillsPanel .skill-item summary`; the
  item text gains usage/dependencies/path. Assert on the expanded item, not a
  hovering tooltip. In the canonical E2E the labels are Chinese because it posts
  `{language:"zh"}` to `/api/settings/language`.
- **Open the guide.** Record `#docsList .doc-item` count before opening; click
  `[data-skill-open-guide]`; wait for `.notebook-host` and
  `#copySkillsGuideCliBtn`. The guide text includes all seeded skill names,
  `#docTitle` contains `Skills`, and the Documents count must be unchanged (the
  guide is not a normal document). `#copyAgentDocCliBtn` and
  `#copyAgentPageCliBtn` must be absent on the guide; only the
  `.skills-agent-id-section` copy button remains. Screenshot the guide.
- **Copy and run the CLI.** Install a clipboard stub before navigation:

  ```js
  await page.addInitScript(() => {
    window.__skillsCopied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => window.__skillsCopied.push(String(text)),
      readText: async () => window.__skillsCopied.at(-1) || '',
    } });
  });
  ```

  Click `#copySkillsGuideCliBtn`; read `window.__skillsCopied.at(-1)`, require it
  starts with `hcanvas skills guide `, includes `--workspace` and `--pretty`,
  and does not include `hcanvas read`. Run the copied command in the same
  isolated environment (or use the canonical E2E's child-process helper); exit
  code 0 and JSON has `kind === "hcanvas-skills-guide"`, a document and
  `skills.length === 3`. Save the payload as evidence.
- **Return to an ordinary document.** Click `[data-sidebar-target="canvases"]`
  and open the first `#docsList .doc-item`; wait for `#copyAgentDocCliBtn`.
  Normal documents must still have their Agent CLI controls.
- **Cleanup.** Run `cleanup --run-id "$RUN"` and confirm the evidence files remain;
  preserve the canonical E2E's screenshots with the run.

## Gotchas

- Skill counts depend on `~/.agents/skills` and the project's `.agents/skills`.
  Only the canonical E2E (which overrides `HOME`/`USERPROFILE`) can assert
  exactly 3; the helper-seeded run sees the machine's real global skills.
- The guide is a special Notebook document with id `doc_skillsguide`. It is
  intentionally absent from the Documents list; check `#docsList .doc-item`
  count before/after opening rather than expecting it there.
- The Skills guide is created lazily on first Skills access and can add
  `.hcanvas/docs/doc_skillsguide.json` plus a history snapshot to Git Changes.
  The helper warms `/api/skills` during seeding; a manual run must expect those
  extra files.
- Keyboard/clipboard reads need an init-script stub (see above) or explicit
  clipboard permissions; without it the copy button may fall back to a toast.
- Labels are localised; the canonical suite sets language to `zh`. Prefer ids,
  `data-*` attributes and the printed JSON payload over button text.
- Do not install, delete or rewrite the globally installed Hcanvas Agent Skill or
  the seeded demo skills during verification; use the scratch project only.
- The guide is not an ordinary document: document notes and normal
  `copyAgentDocCliBtn` controls are intentionally absent. Do not report that as a
  missing feature.
