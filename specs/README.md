# Screen specs

One JSON file per Mission Planner screen, extracted by `tools/mp-extract` from MP's Designer files, neutral (English)
`.resx` files and code-behind `setup(...)` calls; `config/` holds the Setup/Config pages (`GCSViews/ConfigurationView`).
The format is `schema.json`, described in `tools/mp-extract/README.md`.

Regenerate with `pnpm mp-extract --mp <path to MissionPlanner> [--commit <sha>]`. Each spec names the MP commit it
comes from; a diff after a re-run means an upstream screen changed.

## Licence and provenance

The specs are derived from Mission Planner (https://github.com/ArduPilot/MissionPlanner), by Michael Oborne and
contributors, licensed under the GNU General Public License version 3. They are distributed under the same licence,
GPL-3.0-only: see `tools/mp-extract/LICENSE` for the text, and `docs/LICENSING.md`.
