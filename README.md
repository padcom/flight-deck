# Flight Deck

A ground control station for ArduPilot vehicles: flight data, flight planning, setup and configuration, logs and
tools, on Windows, macOS and Linux (x64 and arm64). It's a rewrite of
[Mission Planner](https://github.com/ArduPilot/MissionPlanner) in Electron, TypeScript and Vue, organised the way
Mission Planner users expect, with a new look.

**Status:** early development. Nothing to fly with yet.

## Development

Requires Node 26 and pnpm 12 (`corepack enable`).

```sh
pnpm install
pnpm dev          # the app, with the UI hot-reloading
pnpm check        # lint, types, dependency and licence rules, unit tests
pnpm build && pnpm e2e
```

How it's built: [`docs/`](docs). Start with [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md); the structure is in
[`docs/MONOREPO.md`](docs/MONOREPO.md), the UI architecture in [`docs/ELECTRON-UI.md`](docs/ELECTRON-UI.md).

## Licence

Flight Deck as a whole is licensed under the [GNU General Public License v3.0](LICENSE): parts of it are derived from
Mission Planner (© Michael Oborne and contributors, GPL-3.0). Packages that don't use Mission Planner as a source are
MIT; each package's `LICENSE` file and `package.json` say which (see [`docs/LICENSING.md`](docs/LICENSING.md)).

Flight Deck is not affiliated with or endorsed by the ArduPilot project or Mission Planner.
