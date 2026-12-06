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

## The page trees: `pages.json`

`pages.json` (schema `pages.schema.json`) is Mission Planner's Setup ("Initial Setup", `GCSViews/InitialSetup.cs`) and Config
("Config/Tuning", `GCSViews/SoftwareConfig.cs`) as their BackstageView pages: for each, in the order MP adds them, a stable
`id` (`<view>.<words>`, the argument of the `nav.page` command), MP's English `title` (from the code, `InitialSetup.resx` or
`ExtLibs/Strings/Strings.resx`), the `screen` class (its spec is `config/<screen>.json`, case ignored), the `parent` page it is
listed under (Mandatory Hardware, Optional Hardware, Advanced), `advanced` for pages MP shows only in its advanced mode, and
`when` it is shown. MP's own condition is kept as written in `mp`, with a `note` where `when` is not a plain translation.

It is **written by hand** from those two files, not extracted: the `if`s around `AddBackstageViewPage` mix display flags,
connection state, firmware, version and parameter checks through properties (`isCopter`, `isQuadPlane`, `gotAllParams`),
and turning them into conditions takes judgement a parser would only hide. Check it against the two files when MP's
commit moves.

`when` is a condition, or a list of conditions of which one must hold; a condition holds when all its fields do:

| Field | Holds when |
|---|---|
| `firmware` | the vehicle's MAV_TYPE is of one of these kinds: `copter` (every multirotor and the helicopter: MP's ArduCopter firmware), `heli` (MAV_TYPE_HELICOPTER), `plane` (fixed wing and VTOL), `rover` (rover and boat), `sub`, `tracker` |
| `hasParam` | the vehicle has the parameter |
| `hasAnyParam` | it has one of the parameters |
| `lacksParam` | it does not have the parameter (MP's `else` of a `ContainsKey`) |

What the conditions leave out: MP's display flags (all on by default), connected / disconnected / all parameters received
(Flight Deck lists the pages either way and says what a page needs), the firmware version (`isCopter35plus` becomes
`FRAME_CLASS`), `Q_ENABLE == 1` (becomes `Q_FRAME_CLASS`, which exists only then), `ConfigOSD.IsApplicable()` (becomes
`OSD_TYPE`) and the MAVFtp capability. Left out of the trees: `ConfigParamLoading` (the list's state is shown instead),
`ConfigFirmwareDisabled` (Install Firmware while connected), the Ateryx pages and plugin pages.

## Hand edits: `overrides/`

The specs are only ever written by `tools/mp-extract`. A fix by hand goes in `overrides/<Screen>.json` (schema
`overrides.schema.json`), which the UI applies when it reads the specs (`apps/ui/src/config/overrides.ts`), so a re-run of the
extractor never loses it and a spec's diff still shows only what changed upstream. Per control name:

```json
{
  "$schema": "../overrides.schema.json",
  "screen": "ConfigFailSafe",
  "why": "Where in MP's designer the words come from.",
  "controls": {
    "mavlinkNumericUpDownlow_voltage": { "labelFrom": "label4" },
    "mavlinkComboBoxfs_batt_enable": { "label": "Battery FailSafe" }
  }
}
```

- `label`: the words shown for it (a field's label, a group's heading, a button's text), a new message
  `config.<Screen>.<control>`;
- `labelFrom`: a field's label is another control's text (the Label MP draws beside it), with that control's message;
- `params`: its parameters, replaced; `range`: its range (`min`, `max`, `increment`, `scale`), replaced (either drops the
  setup calls' ranges);
- `hidden`: `true` leaves it out, with everything in it.

A control name (or `labelFrom`) the spec does not have is an error, so a control renamed upstream is seen. After changing an
override, regenerate the words: `pnpm vitest run -u apps/ui/src/config/messages.test.ts`.
