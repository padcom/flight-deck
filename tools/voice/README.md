# The voice

Flight Deck says its messages with recordings that ship with it (`apps/ui/public/voice`, a folder for each language): nothing is computed as it flies. The one
list of them is `apps/ui/src/voice/messages.json`; `pnpm voice` records what is new or changed there, and removes what is gone.

## Adding a message

1. Add it to `messages.json`, in English, and its words in the other languages to `words/<language>.json`.
2. `pnpm voice`, then listen: `pnpm voice --play <its name>` (`--lang pl` for one language). Not good? `pnpm voice <its name>` records it again after a change of its
   words (the same words give the same recording: write it as it should sound, "Q loiter").
3. Commit the list, the words, `recorded` and the clips. `pnpm check` fails when they don't agree.

What a message has:

| | |
|---|---|
| `words` | What is said, with `{value}` where a value goes. |
| `kind` | What switches it off (`SWITCHES` in `voice.ts`): `mode`, `waypoint`, `arming`, `link`, `vehicle`; `general` is on whenever the voice is. |
| `urgent` | `true`: it goes before the others, and cuts them short. For warnings. |
| `values` | The values it is recorded with: numbers (`[{"from": 0, "to": 50, "step": 1}]`; the nearest is said) or the words of each text (`{"RTL": "Return to launch"}`). |
| `otherwise` | The words for any other value. None: nothing is said. |

When it is said, the first two without any code:

- **`hears`**: when the vehicle says something, a regular expression on the text of its message; its first group is the value.
  The first message of the list that matches is said. Messages that match none are read by the computer's own voice if they are
  warnings.
  `"windy": {"kind": "vehicle", "words": "It is too windy.", "urgent": true, "hears": "^Wind too strong"}`
- **`when`**: when one of the vehicle's values is so (a value of the Quick view, `apps/ui/src/flight/fields.ts`, or any other in the
  vehicle's `values`), again every `repeat` seconds.
  `"hot": {"kind": "general", "words": "The motors are hot.", "when": {"field": "escTemp1", "side": "over", "limit": 90, "repeat": 30}}`
- **From code**: `sayings.ts` finds what is due in two looks at the vehicle; or `voice.say({ id, value })` from anywhere that has it.

## The words in another language

A message of `words/<language>.json` is one of:

- a text: `"armed": "Silniki uzbrojone."`;
- texts by the number, where the grammar needs it: the plural forms of the language (`one`, `few`, `many`, `other`), or one number (`=2`):
  `"altitudeMetres": {"one": "Wysokość, {value} metr.", "few": "Wysokość, {value} metry.", "other": "Wysokość, {value} metrów."}`;
- `words`, with `values` and `otherwise` as in `messages.json`.

A new language: its file of words, its code in `apps/ui/src/voice/languages.ts`, and in `record.py` the model that speaks it (`SPEAKERS`) and
how its units are written (`SIGNS`).

## Recording

A Mac with Apple silicon, `uv`, `node` and `ffmpeg` with Opus; the first run downloads about 10 GB of models. Qwen3-TTS (in Polish
Chatterbox) speaks each message in the voice of the samples in `voices`; Whisper listens to the file as it ships; it is kept only if
what is heard is what was to be said, and not the same message with another number. What is not kept after twelve tries is listed: other
words usually help. `pnpm voice --all` records everything again: for another voice, replace the samples, and their words in `record.py`.

Each language but Polish has a sample of its own, made from the English one with Chatterbox: from the English sample, Qwen3-TTS speaks every
language with an English accent. British English has a voice of its own, and the words of the American.
