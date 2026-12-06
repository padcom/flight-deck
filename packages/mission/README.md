# @flight-deck/mission

A mission as it is edited, without the screen: its items, the commands' fields, edits with undo and redo, what is wrong with it,
its route, the cells of its table; the items as the vehicle has them (`wire.ts`) and waypoint files (`waypointFile.ts`). Pure, MIT.

Copied once from Drone Configurator's frontend (`lib/plan`; MIT, same author) on 2026-12-06; from then on it is Flight Deck's own.
What differs: a command the catalog does not name is kept and edited as plain numbers, and ArduPilot's -1 is taken (a jump that
repeats for ever, a speed change that leaves the throttle alone).
