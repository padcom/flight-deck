# Flight Deck

A rewrite of Mission Planner as an Electron + TypeScript + Vue app, in a pnpm monorepo. The decisions are in
`docs/REQUIREMENTS.md` (numbered R…, with the decisions D… they come from in `docs/ESTIMATE.md`); read it before
changing behaviour.

## Commands

- `pnpm dev`: the app with the UI hot-reloading. `pnpm build`, then `pnpm e2e` (Playwright on Electron; its
  windows are unseen and never take the focus, `FLIGHT_DECK_UNSEEN=0` shows them).
- `FLIGHT_DECK_SITL=<an ArduPilot built for SITL> pnpm e2e sitl`: Copter, Plane, QuadPlane, Rover and Sub, simulated by ArduPilot,
  each fly a mission through the app. Skipped without it.
- `pnpm check`: lint, typecheck, dependency rules (`.dependency-cruiser.cjs`), licence rules
  (`tools/check-licences.mjs`), unit tests (Vitest, one run for the whole repository).
- `pnpm voice`: records the spoken messages that are new or changed (`apps/ui/src/voice/messages.json`, how:
  `tools/voice/README.md`); on a Mac only. `pnpm check:voice` says which are missing.
- `python3 tools/methodic/steps.py <a checkout of ArduPilot's Methodic Configurator>` writes the wizard's multicopter steps;
  `python3 tools/methodic/vehicles.py [<ArduPilot's apm.pdef.xml files>]` the plane's, rover's and helicopter's, checking their parameters.
- Pin exact dependency versions. Commit to main and push.

## Structure (docs/MONOREPO.md)

- `apps/desktop` Electron main and preload; `apps/backend` the utility process; `apps/ui` the renderer (Vue).
- `packages/*` are TypeScript sources consumed as `workspace:` dependencies, never published.
- Every package declares `"license"` (MIT, or GPL-3.0-only once Mission Planner is used as a source for it, see
  `docs/LICENSING.md`) and `"flightDeck": { "environment": "pure" | "node" | "dom" }`, with the matching `LICENSE`
  file and tsconfig base from `packages/config`. An MIT package never depends on a GPL one.
- The UI talks to the backend only through `packages/contract` over `packages/ipc`. It never imports Node, Electron or
  the MAVLink packages (ESLint enforces it).
- The screens are vue-router's routes (`apps/ui/src/navigation.ts`, `router.ts`); a command goes to one with `ctx.go`.
- Everything the user can do is a command run through `invoke` (docs/ELECTRON-UI.md, "Commands").

## Code style

What VueUse (`@vueuse/core`) has is taken from there, not written again: injected state (`apps/ui/src/injectable.ts` over
`createInjectionState`), stored settings, listeners, timers, observers.

The padcom ESLint rules apply unweakened: JSDoc on every exported item and member, functions of at most 32 lines and
complexity 4. Tests are top-level `it` blocks (a long `describe` breaks the function length rule). Code and docs are in
English; every user-visible string goes through `apps/ui/src/i18n/locales/en.json`, and into each language's file in
`locales/translations` (`pnpm check:translations`).
