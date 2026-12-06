# @flight-deck/firmware

ArduPilot's firmware, without files, network or ports: its server's manifest (`manifest.ts`), an `.apj` file (`apj.ts`), the
bootloader's upload protocol over a byte stream (`bootloader.ts`) and a bootloader for tests (`simbootloader.ts`). Pure, MIT.

Written from the protocol as PX4 and ArduPilot publish it; nothing is taken from Mission Planner. Images with a part for
external flash are refused: that part of the protocol is not here.
