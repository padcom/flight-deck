# Requirements

The requirements for the Mission Planner rewrite, as decided so far (2026-12-06). Each one is short and checkable; the
reasoning and the details are in the document named after it. The decision numbers (D1–D22) are those in
`ESTIMATE.md`, "Decisions so far". When a decision changes, change it here and there.

## Product and platforms

- **R1. Targets:** Windows, Linux and macOS, each on x64 and arm64 (six packages), built and smoke-tested in CI.
- **R2. Technology:** Electron with TypeScript end to end; Vue 3 and Vite for the UI (D2, D3). `ELECTRON-UI.md`
- **R3. Repository:** this repository, as a pnpm monorepo of thin apps and packages, each package declaring its
  environment (`pure`, `node`, `dom`); the UI never talks MAVLink directly (D1, D4). `MONOREPO.md`
- **R4. Scope:** Mission Planner's capabilities on these platforms: flight data, flight planning, setup, configuration,
  simulation (SITL), logs and tools. Not included: Android/iOS, Python scripting (the Scripts tab and its API),
  translations and their editor, a theme editor, Mission Planner's C# plugins and any extension API, spoken alerts,
  X-Plane/RealFlight HIL, AVR/APM2 flashing, tlog thumbnails, Dowding and Dronelogbook clients, MAVFTP mounted as a
  drive (D7, D17, D18, D22). `ESTIMATE.md`
- **R4a. Releases:** the first usable release supports **Copter**; the parity release adds Plane, Rover, Sub, Heli and
  Tracker (D20). After parity: video under the HUD (D16), several vehicles at once with swarm tools (D21), and Lua
  scripting of the application (D22). The UI handles one vehicle until then; the backend's session model is per
  vehicle from the start.
- **R5. Organisation:** a Mission Planner user finds each capability where they expect it (fly, plan, set up,
  configure, simulate). Layouts, look and wording are this project's own, not Mission Planner's (D6, D11).

## Licence

- **R6. MIT** for every package and the repository (D11). `LICENSING.md`
- **R7. Clean room:** nothing derived from Mission Planner's code, layouts, wording, icons, images, sounds or sample
  files; no GPL code from elsewhere. Sources are the MAVLink specification, ArduPilot's documentation and source,
  vendor manuals, SITL and our own design. Every PR states its sources.
- **R8. Dependencies:** licences checked in CI against an allow-list; GPL fails the build; LGPL only for native
  libraries loaded at run time. Third-party notices ship with the app.

## Look and feel

- **R9. Drone Configurator's look and feel,** as its own package (`packages/design`) with a style guide app
  (`apps/gallery`), shared with Drone Configurator (D5). `MONOREPO.md`
- **R10. One theme:** Drone Configurator's dark theme. No light or high-contrast theme (D8).
- **R11. English only,** no RTL. Strings still go through one `en` catalog (D9).
- **R12. 44 px** controls and table rows everywhere. Panes that hold tables are resizable and remember their size, so
  more rows are a drag away (D10).
- **R13. Accessibility:** WCAG AA contrast (tested), every action reachable by keyboard, labelled controls.

## Commands

All in `ELECTRON-UI.md`, "Commands" and the palette sections.

- **R14. Command-driven:** everything the user can do is a command with a stable id, run only through
  `invoke(id, args)`: vehicle actions, reading and writing parameters, missions and logs, navigation between screens
  and pages, editing, files, settings (D14).
- **R15. No work outside commands:** buttons, menus, toolbars, keys and the palette only invoke commands; components
  don't call the backend or the router directly (enforced by lint rules). Reading state for display is not a command.
- **R16. Preconditions:** a command that can't run says why; everything bound to it shows that state and reason.
- **R17. Dangerous commands** ask for confirmation, whatever started them.
- **R18. Arguments:** commands can take typed arguments with a schema (types, units, ranges, defaults, choices).
- **R19. Asking commands:** a command whose arguments the user has to give has a companion `<id>.ask` command. It opens
  a dialog generated from the schema (or the command's own dialog), prefilled from the current state or the last
  values, validates, and on OK runs the real command through `invoke`. Preconditions are checked when it opens and
  again on OK. A dangerous command is confirmed once: the dialog's OK is the confirmation.
- **R20. Trace:** every `invoke` is logged with its arguments and result.
- **R21. No testing screen:** Mission Planner's Ctrl+F "temp" screen is replaced by commands. Which of its tools are
  kept, moved to a screen or dropped is triaged in `ELECTRON-UI.md` (D12, accepted as D19).

## Command palette

- **R22. Available on every screen,** from a key and a header button.
- **R23. Contents:** all listed commands (asking commands rather than the commands they run; commands with fixed
  arguments, such as one per flight mode), and parameters once at least two characters are typed.
- **R24. Picking a parameter** opens the Full parameter list with the search cleared and the group on All, and selects
  that parameter.
- **R25. Order:** (1) recently used entries, last used first; (2) the other commands, most widely used first by a fixed
  popularity weight, then by label; (3) the other parameters, starred first, then by match. With a query, match
  quality comes first, then that order (D13).
- **R26. Recently used:** a persistent LRU list of 20 entries (a command with its arguments, so parameters too),
  stored in the user's settings. Entries that no longer exist are skipped. Dangerous commands are never promoted.
- **R27. Unavailable commands** stay listed, dimmed, with the reason.

## Keyboard shortcuts

- **R28. Any command can have a shortcut,** including a command with fixed arguments and an asking command.
- **R29. Configurable in Settings › Keyboard shortcuts:** search, key capture, conflict detection with an offer to move
  the keys, reset one or all, export and import.
- **R30. Stored as overrides** of the defaults, so new defaults arrive with updates.
- **R31. Scopes:** global, or a screen or pane; the most specific wins. Typing in a text field never triggers an
  unmodified key.
- **R32. Dangerous commands** can only be bound to a key with a modifier, and still confirm.

## Features with specific requirements

- **R35. Log graph expressions:** the log browser accepts user-written expressions over log fields, in our own safe
  expression language with helpers (math, units, wind, distance); no Python (D15).
- **R36. OSD editor** for ArduPilot's onboard analog OSD on the **AT7456E**: the OSD screens laid out by drag and drop
  on a PAL/NTSC preview, with the font choice, writing ArduPilot's OSD parameters. Analog only (D17).
- **R37. Files on the vehicle** through an in-app MAVLink FTP browser (browse, upload, download, delete); no drive
  mount (D18).
- **R38. Lua scripting (later release):** scripts run sandboxed in their own process and use the command layer only:
  they invoke commands and read the state the UI reads. A script manager and editor come with it (D22).

## Behaviour with the vehicle

- **R33. Writes are verified:** every write to the vehicle is read back; the UI shows pending, confirmed, changed by the
  vehicle or failed, and is never optimistic about what the vehicle owns.
- **R34. Parameter changes** are collected and written only after the user reviews them.

## Still open

Nothing at the moment. The former open decisions were settled on 2026-12-06 (D15–D22 in `ESTIMATE.md`).
