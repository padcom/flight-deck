# The voice

Flight Deck says its messages with recordings that ship with it (`apps/ui/src/voice/clips`): nothing is computed as it flies. The one
list of them is `apps/ui/src/voice/messages.json`; `pnpm voice` records what is new or changed there, and removes what is gone.

## Adding a message

1. Add it to `messages.json`.
2. `pnpm voice`, then listen: `pnpm voice --play <its name>`. Not good? `pnpm voice <its name>` records it again after a change of its
   words (the same words give the same recording: write it as it should sound, "Q loiter").
3. Commit the list, `recorded.json` and the clips. `pnpm check` fails when they don't agree.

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

## Recording

A Mac with Apple silicon, `uv`, `node` and `ffmpeg` with Opus; the first run downloads about 7 GB of models. Qwen3-TTS speaks each message
in the voice of `voice.flac`; Whisper listens to the file as it ships; it is kept only if what is heard is what was to be said, its
numbers exactly. What is not kept after eight tries is listed. `pnpm voice --all` records everything again: for another voice, replace
`voice.flac` and its words in `record.py`.
