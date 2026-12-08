# Requirements

The requirements for **Flight Deck**, the Mission Planner rewrite, as decided so far (2026-12-06). Each one is short and checkable; the
reasoning and the details are in the document named after it. The decision numbers (D1–D29) are those in
`ESTIMATE.md`, "Decisions so far". When a decision changes, change it here and there.

## Product and platforms

- **R1. Targets:** Windows, Linux and macOS, each on x64 and arm64 (six packages), built and smoke-tested in CI.
- **R1a. Minimum versions:** ArduPilot 4.4 and newer (older firmware isn't tested); Windows 10 and 11; macOS 12 and
  newer; Linux with glibc 2.31 or newer, as AppImage and .deb (D26).
  The AppImage needs FUSE 2 (`libfuse2t64` on Debian and Ubuntu, `libfuse2` on their older releases).
- **R2. Technology:** Electron with TypeScript end to end; Vue 3 and Vite for the UI (D2, D3). `ELECTRON-UI.md`
- **R3. Repository:** this repository, as a pnpm monorepo of thin apps and packages, each package declaring its
  environment (`pure`, `node`, `dom`); the UI never talks MAVLink directly (D1, D4). `MONOREPO.md`
- **R4. Scope:** Mission Planner's capabilities on these platforms: flight data, flight planning, setup, configuration,
  simulation (SITL), logs and tools. Not included: Android/iOS, Python scripting (the Scripts tab and its API),
  a translation editor, a theme editor, Mission Planner's C# plugins and any extension API,
  X-Plane/RealFlight HIL, AVR/APM2 flashing, tlog thumbnails, Dowding and Dronelogbook clients, MAVFTP mounted as a
  drive (D7, D17, D18, D22). Dropped later: the joystick, downloading and choosing simulators (ArduPilot's
  `sim_vehicle.py` is used instead), and downloading maps ahead. Taken back in (2026-12-08): spoken alerts. `ESTIMATE.md`
- **R4a. Releases:** the first usable release supports **Copter**; the parity release adds Plane, Rover, Sub, Heli and
  Tracker (D20). After parity: video under the HUD (D16), several vehicles at once with swarm tools (D21), and Lua
  scripting of the application (D22). The UI handles one vehicle until then; the backend's session model is per
  vehicle from the start.
- **R5. Organisation:** a Mission Planner user finds each capability where they expect it, under the names they know
  (screens, tabs, groups, fields, actions). The look is Drone Configurator's (D6), but for the
  menu and the buttons, which look as Mission Planner's.

## Licence

- **R6. Licence by package:** Mission Planner may be used as a source. A package that uses it is GPL-3.0; every other
  package is MIT. The applications, and so the distributed Flight Deck, are GPL-3.0 (D11). `LICENSING.md`
- **R7. Separation:** an MIT package never depends on a GPL one (checked in CI). GPL packages credit Mission
  Planner.
- **R8. Dependencies:** licences checked in CI against an allow-list per licence; third-party notices ship with the
  app.
- **R8b. Hosting:** a public GitHub repository, so the source of every build is available as GPL-3.0 requires; CI
  on GitHub Actions for all six targets; releases and auto-update through GitHub Releases (D24).
- **R8c. Unsigned builds** for now; no auto-update on macOS until signing is set up (D28).
- **R8a. Name:** the product is **Flight Deck**; Mission Planner's name, logo and icons aren't used (D23).

## Look and feel

- **R9. Drone Configurator's look and feel,** copied in once as a starting point, as its own package
  (`packages/design`) with a style guide app (`apps/gallery`). It's used only inside this monorepo (a `workspace:`
  dependency), never published or shared; Flight Deck is a separate application from Drone Configurator (D5).
  `MONOREPO.md`
- **R10. One theme:** Drone Configurator's dark theme. No light or high-contrast theme (D8).
- **R11. Languages:** English and 22 translations (decided 2026-12-08, replacing D9), no RTL. The `en` catalog is the source; each
  language has one file (`apps/ui/src/i18n/locales/translations`), complete, checked in CI (`pnpm check:translations`).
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
- **R29. Configurable in Config › Keyboard shortcuts:** search, key capture, conflict detection with an offer to move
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

- **R39. Map tiles:** OpenStreetMap and Esri World Imagery by default, with attribution; Mapbox, MapTiler,
  Thunderforest and similar only with the user's own API key; custom WMS/XYZ sources. No Google or Bing tiles used
  outside their terms (D25).

## Behaviour with the vehicle

- **R33. Writes are verified:** every write to the vehicle is read back; the UI shows pending, confirmed, changed by the
  vehicle or failed, and is never optimistic about what the vehicle owns.
- **R34. Parameter changes** are collected and written only after the user reviews them.

## Still open

Nothing at the moment. The former open decisions were settled on 2026-12-06 (D15–D22 in `ESTIMATE.md`).
