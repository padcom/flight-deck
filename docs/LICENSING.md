# Licensing: MIT by default, GPL-3.0 where Mission Planner is a source

Decided 2026-12-06 (replacing the clean-room decision made earlier the same day): **Mission Planner may be used as a
source** for how features work: its code, its behaviour, its screens' organisation and wording. Code derived from it is
licensed as Mission Planner is, **GPL-3.0**. Everything else stays **MIT**. This is an engineering plan, not legal
advice: have a lawyer review it before the first release.

## The rule, per package

- **Every package starts MIT.** Its `package.json` says `"license": "MIT"`, with an MIT `LICENSE` file.
- **A package becomes GPL-3.0 the first time Mission Planner is used as a source for it** (code read, translated or
  paraphrased; data or wording copied). The same change switches its `license` field and `LICENSE` file and adds a line
  to its README naming what was used. It never goes back to MIT.
- **An MIT package must not depend on a GPL package.** dependency-cruiser enforces it from the `license` fields, in CI.
- **The applications are GPL-3.0** (`apps/desktop`, `apps/backend`, `apps/ui`, `apps/cli`): they combine GPL packages,
  so the distributed Flight Deck is GPL-3.0 as a whole, with its source published, as GPL-3.0 requires.
- **Attribution:** GPL packages credit Mission Planner (Michael Oborne and contributors) in their README and in the
  app's About box; files translated from a specific Mission Planner file name it in a header comment.

## What we expect to be MIT and GPL

A forecast, not a rule: the package's first change that uses Mission Planner decides.

| Expected MIT | Expected GPL-3.0 |
|---|---|
| `design` (must stay MIT, see below), `mavlink` (pikoc-mavlink and mavgen output), `contract`, `ipc`, `telemetry`, `param-metadata`, `config`, `testing`, `apps/gallery`, `tools/mavlink-gen` | `vehicle` (state model and quirks), `logs`, `geo` (survey/grid), `gps-inject`, `dronecan` and `tools/dsdl-gen` (if MP's generator is reused), `firmware`, `transports`, `ui-forms`, `ui-map` editing, `tools/mp-extract`, `specs/`, the apps |

## Drone Configurator and the other MIT projects

- **Drone Configurator → here:** always allowed (MIT into MIT or GPL).
- **Here → Drone Configurator:** only from MIT packages. `packages/design` must stay MIT and free of anything taken
  from Mission Planner, so Drone Configurator can use it: changes come from the design boards and Drone Configurator's
  rules only. CODEOWNERS on `packages/design` and a PR checklist item keep that visible.
- **Drone Configurator's own clean-room rule** is unchanged: whoever works on Drone Configurator doesn't use Mission
  Planner as a source there. Work on this repository's GPL packages doesn't flow into Drone Configurator.

## What still can't be used

- **Mission Planner's trademarks:** the name "Mission Planner", its logo and icons. The product is **Flight Deck**
  (decided 2026-12-06).
- **Map imagery against its provider's terms** (see the tile provider decision).
- Code under licences incompatible with GPL-3.0 (for example GPL-2.0-only, proprietary).

## Dependencies

- Checked in CI. MIT packages: MIT, ISC, BSD-2/3-Clause, Apache-2.0, 0BSD, BlueOak, Boost, CC0, Unlicense. GPL packages
  and the apps may also use LGPL and GPL-3.0-compatible code (for example UAVLogViewer or WebTools, GPL-3.0, and
  pymavlink's helpers, LGPL).
- Third-party notices are generated into the About box and the installers.

## Before the first release

- A lawyer reviews this page and the per-package licence check.
- If `mavlink` is to stay MIT: confirm that pikoc-mavlink reimplements node-mavlink and mavlink-mappings (both LGPL)
  rather than translating them. If it translates them, `mavlink` has to be LGPL or GPL-3.0 instead.
