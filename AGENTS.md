# Project instructions

## Docs

- See [Block the Reels feed](docs/reels.md) and [Stories](docs/stories.md) for feature behavior and gotchas.
- When a feature evolves or a bug is fixed, update the relevant guide in `docs/` in the same change. Keep its Given–When–Then scenarios and gotchas in sync with the behavior and tests.

## Coding guidelines

- Preserve Instagram's native posts, interactions, and account state. No private API, account scraping, telemetry, or backend.
- Use the [test-driven development skill](.agents/skills/test-driven-development/SKILL.md) for coding.
- Use the [systematic debugging skill](.agents/skills/systematic-debugging/SKILL.md) for fixing bugs and issues.
- Use the [modularity design skill](.agents/skills/modularity-design/SKILL.md) when designing or revising module boundaries and contracts.
- Use the [modularity review skill](.agents/skills/modularity-review/SKILL.md) when reviewing architecture, coupling, and module boundaries.
- Use the [deep module refactor skill](.agents/skills/deep-module-refactor/SKILL.md) when simplifying interfaces and moving implementation details into the modules that own them.

## Validation

- Verify browser behavior in Zen; DOM fixtures alone do not prove compatibility with Instagram.
- Validate UI changes with before and after screenshots of the same view at the same viewport size. Compare them for the intended change and unintended layout shifts.
- Check browser console for issues introduced by the extension.

## Releases

- For Firefox Add-ons release preparation, submissions, or listing updates, use the [Firefox Add-ons release skill](.agents/skills/firefox-addons-release/SKILL.md).
- For iOS releases of the Safari extension, use the shared `asc-xcode-build` skill to archive the `Just Following` scheme and export the IPA, `asc-testflight-orchestration` for TestFlight distribution, and `asc-release-flow` for App Store submission.

## Finishing a task

- Clean up when finishing a task: remove temp directories you created, and keep only current deliverables in `artifacts/` (the shipped Safari IPA and xcarchive, the submitted Firefox ZIP, store screenshots). Delete superseded or failed builds, ExportOptions plists, and logs or JSON dumps once their step has succeeded. Write one-off logs to a temp directory instead of `artifacts/`.
- Ask the user whether they would like to learn how a change works.
