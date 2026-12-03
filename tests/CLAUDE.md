# CLAUDE.md — tests

> Scoped orientation for `tests/**`.
> Read with the files of this folder.

## Scope

- Governs: the acp mod's tests, run by the engine's test kit: its decisions called directly, and the whole mod against a stand-in world.
- Does not govern: the bridge's own test, which runs the real bridge against a stub agent, in `bridge/CLAUDE.md`.

## Folder Index

```
tests/
  kit.tsx                 what a pane test is written with: the test that ends its bridge, the pane mounted, a command typed, a tool used, what was drawn
  world.tsx               the stand-in world a pane test runs in: what it records, the engine's own answers, the pane and the prompt
  world-disk.tsx          the world's files and programs: the journals written, the folder the files tab reads, git, npm, the bridge's process
  world-bridge.tsx        the world's bridge: sessions numbered as they open, their events, their settings
  fixtures.ts             the tabs and tables the decision tests share
  register.test.tsx       sessions in the pane: a turn, the box, a tab opened, closed and reloaded, the bridge started and installed
  roundtable.test.tsx     a roundtable in the pane: seated, held to its mode, discussing, closed
  files-tab.test.tsx      the files tab in the pane
  journals.test.tsx       journals, the earlier sessions listed and reopened
  tools.test.tsx          Claude's tools, and what /acp on and /acp allow change
  view.test.ts            a tab's decisions, called directly
  table.test.ts           a roundtable's discussion
  vote.test.ts            a roundtable's vote
  box.test.ts             what the pane's box offers and does
  allow.test.ts           what is allowed without asking
  files.test.ts           the files tab's decisions
  archive.test.ts         a journal's decisions
```

## Gotchas

- The test kit waits on the bridge's still-open process at every act, so the pane's acts are spread over short tests, and each test ends its bridge, since a reader left waiting fails the file. It raises no key, so what the keys do is proven by `turned`, `keyed` and `scrolled`, and by hand. Its fake bridge numbers sessions as they open, and a table opens its seats at once, so a test reads which session an agent was given.
- A file of tests is not imported by another: its tests would run again there. What two files share is in `kit.tsx`, the `world` files or `fixtures.ts`.

## Verification

- Focused test/check command: `claude plugin test .`.
