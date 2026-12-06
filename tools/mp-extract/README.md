# @flight-deck/mp-extract

Reads Mission Planner's screens and writes one spec (JSON) per screen to `specs/`. The specs are the input of the Vue
skeleton generator (`docs/ELECTRON-UI.md`, "Forms from data, not by hand"); they are checked in, so a changed MP screen
shows as a diff. GPL-3.0-only, like everything made from Mission Planner (`docs/LICENSING.md`): it reads Mission
Planner (https://github.com/ArduPilot/MissionPlanner), by Michael Oborne and contributors, and `fixtures/` holds
`GCSViews/ConfigurationView/ConfigAC_Fence.Designer.cs`, `.resx` and `.cs` from it (commit `adbcb309`), unchanged but
for line endings.

```sh
pnpm mp-extract --mp ../MissionPlanner [--commit <sha>] [--out specs] [--strict] [paths…]
```

- `--mp`: Mission Planner's checkout. Relative paths are relative to where pnpm was run.
- `--commit`: the commit written into each spec. Defaults to `git rev-parse HEAD` in `--mp`; required when `--mp` isn't
  a git checkout.
- `--out`: the specs folder (default: the repository's `specs/`). `GCSViews/ConfigurationView/X.Designer.cs` goes to
  `<out>/config/X.json`; any other folder to `<out>/<folder name, lower case>/X.json`.
- `--strict`: exit with 1 when any screen has a warning.
- `paths`: Designer files relative to `--mp`. Default: every `GCSViews/ConfigurationView/*.Designer.cs`.

It prints how many screens extracted without warnings and the warnings left, by kind and by screen.

It is TypeScript run by Node directly (type stripping: imports name their `.ts` files, only erasable syntax). There is
no .NET: the Designer files are machine-generated and use a small subset of C#, which a small parser reads.

## What it reads

For a screen `X`:

1. **`X.Designer.cs`**, the body of `InitializeComponent()` only. It is a flat list of statements of a few shapes, each
   with a handler (`src/model.ts`):

   | Statement | Gives |
   |---|---|
   | `this.x = new T(...)` | a component `x` of type `T` |
   | `this.x.Prop = expr`, `this.x.Prop.Sub = expr`, `this.Prop = expr`, `x.Prop = expr` | a property |
   | `this.p.Controls.Add(this.x[, col, row])`, `this.Controls.Add(this.x)`, `this.split.Panel1.Controls.Add(...)`, `Columns.AddRange(...)`, `DropDownItems.AddRange(...)` | the parent (and slot, and cell) |
   | `this.x.Items.Add(...)`, `this.x.Items.AddRange(new object[] {...})` | a list's items |
   | `resources.ApplyResources(this.x, "key")` | where the control's resources are |
   | `this.toolTip1.SetToolTip(this.x, text)` | its tooltip |
   | `this.table.SetRow/SetColumn/SetRowSpan/SetColumnSpan(this.x, n)` | its cell |
   | `this.x.Click += new System.EventHandler(this.handler)` | an event handler |
   | `Type local = ...` and statements on locals (resource manager, cell styles) | nothing |
   | `SuspendLayout`, `ResumeLayout`, `PerformLayout`, `((ISupportInitialize)(this.x)).BeginInit()`/`EndInit()`, `RowStyles`, `ColumnStyles`, `DataBindings` | nothing (layout) |

   Expressions: names (with `global::`), member access, calls, casts, `typeof`, `new T(...)` with arguments and
   initializers, `new decimal(new int[] {lo, mid, hi, flags})`, unary and binary operators. Literals: strings
   (regular with escapes, verbatim `@"..."`), characters, numbers with `F`/`D`/`M`/`L`/`U` suffixes and hex.
   A statement that doesn't parse or that no handler recognises becomes a warning with its file and line, never
   dropped silently.
2. **`X.resx`**, the neutral (English) one only, never `X.<culture>.resx`: `ctl.Text`, `ctl.ToolTip`, `ctl.Dock`,
   `ctl.Visible`, `ctl.TabIndex`, `ctl.Location` (order only), `ctl.Minimum`/`Maximum`/`Increment`,
   `table.LayoutSettings` (the cells of a TableLayoutPanel), `$this.Text`, and the strings of `resources.GetString`
   (combo box items `ctl.Items`, `ctl.Items1`…). Binary entries (images) are skipped. A small reader, no XML
   dependency: the format is regular.
3. **`X.cs`**, the code-behind, for the `<control>.setup(...)` calls of MP's controls. From each: the arguments as
   written, the parameter names (the upper-case string literals among them, in order, without repeats), and the
   numbers the signature gives meaning to, when they are literals:

   | Control | Signature | Kept |
   |---|---|---|
   | `MavlinkNumericUpDown` | `setup(min, max, scale, increment, "PARAM" \| new[] {"P1", "P2"}, params, ...)` | `range` |
   | `MavlinkCheckBox` | `setup(on, off, "PARAM" \| new[] {...}, params, ...)` | `values` |
   | `MavlinkComboBox` | `setup(options, "PARAM", params)`, `setup(new[] {...}, params)` | parameters |
   | `RangeControl` | `setup("PARAM", desc, label, increment, scale, min, max, value)` | `range` |

   A control set up more than once (`RTL_ALT_M` or `RTL_ALT`, `ATC_RAT_PIT_IMAX` or `RATE_PIT_IMAX`) keeps every call.
   A `setup` on something that isn't a designer control (a local in a loop, a control made in code) is a warning.

## The spec

Schema: `specs/schema.json`. One file per screen, `JSON.stringify(spec, null, 2)` with a final newline:

```json
{
  "$schema": "../schema.json",
  "source": { "path": "GCSViews/ConfigurationView/ConfigAC_Fence", "commit": "adbcb309…" },
  "name": "ConfigAC_Fence",
  "title": null,
  "controls": [
    {
      "name": "tableLayoutPanel1",
      "type": "TableLayoutPanel",
      "children": [
        { "name": "label6maxalt", "type": "Label", "text": "Max Alt", "cell": { "col": 0, "row": 3 } },
        {
          "name": "mavlinkNumericUpDown1",
          "type": "MavlinkNumericUpDown",
          "params": ["FENCE_ALT_MAX"],
          "range": { "min": 10, "max": 1000, "increment": 1 },
          "cell": { "col": 1, "row": 3 },
          "setup": [{ "args": ["10", "1000", "(float)CurrentState.fromDistDisplayUnit(1)", "1", "\"FENCE_ALT_MAX\"", "MainV2.comPort.MAV.param"], "params": ["FENCE_ALT_MAX"], "range": { "min": 10, "max": 1000, "increment": 1 } }]
        }
      ]
    }
  ],
  "components": [],
  "warnings": []
}
```

A control has `name` and `type` (without the namespace), then only the fields it has, always in this order:

| Field | From |
|---|---|
| `text`, `tooltip` | the designer or the .resx (`SetToolTip`, `ctl.ToolTip`) |
| `params` | every setup call's parameters (all alternatives), then a designer `ParamName` |
| `range` | `{ min, max, increment, scale }`: the range all setup calls agree on, without min and max when both are 0 (MP then uses the parameter's metadata); for a control without setup, the designer's `Minimum`, `Maximum`, `Increment` |
| `values` | a check box's `{ on, off }` |
| `items` | a list's items |
| `events` | handlers by event, the event in lower camel case (`click`, `valueChanged`), sorted |
| `cell` | `{ col, row }` in a TableLayoutPanel, with `colSpan`/`rowSpan` when more than 1 |
| `slot` | the part of the parent (`Panel1` of a SplitContainer) |
| `dock` | `Top`, `Bottom`, `Left`, `Right`, `Fill` (never `None`) |
| `visible` | `false` when the control starts hidden; absent otherwise |
| `image` | the `Properties.Resources` image it shows |
| `setup` | each setup call, in source order: `args` as written, `params`, `range`, `values` (no line numbers, so a spec only changes when a call does) |
| `children` | the controls in it |

Order: children of a parent are sorted by cell (row, then column), then TabIndex, then location (y, then x), then
name. `components` lists the non-visual components and the controls never added to the screen, by name. Warnings are
sorted by file and line. Strings sort by code unit, so the output is the same on every machine.

Dropped as layout noise: sizes, locations, fonts, margins, paddings, `AutoSize`, `ImeMode`, colours, anchors, row and
column styles, `Enabled`, `TabIndex` (kept only as order), data bindings.

Warning kinds: `unparsed` (a Designer statement the parser can't read), `unrecognised-statement` (one it reads but no
handler knows), `missing-resource` (`GetString` of a key not in the .resx), `setup-unknown-control`,
`no-initialize-component`, `missing-resx`.
