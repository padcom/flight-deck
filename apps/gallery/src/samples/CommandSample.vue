<template>
  <section class="command-demo">
    <h3>{{ t('gallery.section.commands') }}</h3>
    <p class="muted">{{ t('gallery.commands.intro') }}</p>
    <h4>{{ t('gallery.commands.looks') }}</h4>
    <div class="row">
      <CommandButton command="demo.save" icon-position="left" />
      <CommandButton command="demo.connect" look="primary" icon-position="left" />
      <CommandButton command="demo.reboot" look="flight" icon-position="left" />
      <CommandButton command="demo.save" look="plain" icon-position="left" class="command-demo-plain" />
    </div>
    <h4>{{ t('gallery.commands.positions') }}</h4>
    <div class="row">
      <CommandButton v-for="position in POSITIONS" :key="position" command="demo.save" :icon-position="position" />
      <CommandButton command="demo.save" icon-only />
    </div>
    <h4>{{ t('gallery.commands.states') }}</h4>
    <div class="row">
      <CommandButton command="demo.reboot" icon-position="left" />
      <span class="muted">{{ t('gallery.commands.disabledNote') }}</span>
    </div>
    <div class="row">
      <CommandButton command="demo.go.first" icon-position="left" />
      <CommandButton command="demo.go.second" icon-position="left" />
      <CommandButton command="demo.palette" look="primary" icon-position="left" />
    </div>
    <p class="command-demo-said" aria-live="polite">{{ demo.ctx.said.value }}</p>
    <CommandPalette />
    <CommandKeys />
  </section>
</template>

<script setup lang="ts">
// The command parts' samples: CommandButton in each look, with the icon in each place, disabled with its reason, as a link,
// and the palette (its button, or Ctrl+P). They run the demo registry of demoCommands.ts, given to them here.
import { CommandButton, CommandKeys, CommandPalette, provideCommands } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { createDemo } from './demoCommands'

const { t } = useI18n()
const demo = createDemo(useRouter(), (key, params) => t(key, params ?? {}))
provideCommands(demo.host)

/** Where a button's icon can be. */
const POSITIONS = ['top', 'left', 'right', 'bottom', 'none'] as const
</script>
