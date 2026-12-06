# @flight-deck/ui-forms

The parameter forms: `ParamField` (a parameter's control, a number, a choice from names or the bits of a bitmask, with a line that
says whether it shows the vehicle's value, a draft, a write under way, verified or rejected, or a conflict), its controls
`NumberField` and `BitField` (the choice is the design kit's `EnumField`), `FieldStatusLine`, `PanelField` (a `ParamField` drawn
from the parameter's metadata), `PanelForm` (the rows of a settings panel, parameters among them) and `TruthValue` (a value with
its state in words). Copied once from Drone Configurator's frontend (`components/fields`, `lib/params/panelForm.ts`; MIT, same
author) on 2026-12-06; from then on Flight Deck's own. GPL-3.0-only, as docs/LICENSING.md expects of this package (no Mission
Planner source is used in it yet). The rules of the values (units, ranges, steps, bits, the field's status) are
`@flight-deck/param-metadata`.

`apps/gallery` shows a `PanelForm` over made-up parameters: `pnpm gallery`.

## Using it

```ts
import '@flight-deck/design/styles.css'
import '@flight-deck/ui-forms/styles.css'
import { kitMessages } from '@flight-deck/design'
import { formMessages, PanelForm } from '@flight-deck/ui-forms'

createI18n({ legacy: false, locale: 'en', messages: { en: { ...kitMessages, ...formMessages, ...appMessages } } })
```

The words are under `forms.` in `src/i18n/locales/en.json` (also the words for param-metadata's `MetadataProblem` and
`MetaWarning` codes, under `forms.metadata.` and `forms.warn.`); an app that precompiles its messages adds that folder to its
`@intlify/unplugin-vue-i18n` `include`.

## What the app gives a form

The fields hold nothing and know no store or backend. For each parameter the app gives:

- **`facts: FieldFacts`**: what the vehicle holds (`vehicle`, undefined until it has said), the person's `draft` (or null), the
  vehicle's value when the draft was begun (`basis`: a different `vehicle` now is a conflict), and where the write is (`write`:
  `idle`, `writing`, `verified` once read back, `rejected`, with `rejection` saying why).
- **`meta?: ParamMeta`**: from `parseMetadata` of the vehicle's apm.pdef.xml (the control, unit, range, step, named values and bits,
  read-only); without it the field is a plain number.
- **`type?`**: the parameter's type on the vehicle (INT8 … REAL32), so values are the numbers the vehicle holds.
- **`disabled?`**: off for the app's reasons (no vehicle, the list still coming, armed).

And it listens: `draft` (PanelField) or `change(id, value)` (PanelForm) with the new value in the stored unit, `keep` and `take`
for a conflict; then it keeps the draft, writes it through the contract, and gives the new facts back.
