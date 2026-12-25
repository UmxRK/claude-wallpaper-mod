import type { EngineInterface, Register } from 'claude-code'

import type { Appearance, WallpaperSettings } from '../types'
import {
  SCENE, addWallpaper, attempt, openCatalogue, openSidebar, removeWallpaper, setAppearance, showTheme, toggleSidebar, tweak,
} from './actions'
import { allWallpapers, drawScene } from './art'
import { catalogue } from './catalogue'
import { bare, isOnButton, withButton } from './corner'
import { parseSliderKey } from './controls'
import { APPEARANCE_RANGES, RANGES } from './settings'
import { sidebar } from './sidebar'
import { loadPrefs, readPrefs, savePrefs, setView, readView, syncPrefs } from './store'

/** Brings the saved settings into the session, and the wallpaper with them. */
async function begin($: EngineInterface) {
  const prefs = await loadPrefs($)
  const isCloud = (await $.env.get('CLAUDE_CODE_REMOTE')) === 'true'
  // An import that was running ended with the module that ran it.
  await setView($, { import: { phase: 'idle', message: '' }, hasClients: !isCloud })
  if (prefs.active !== null || prefs.appearance.launcher === 'corner') await showTheme($, prefs)
  return prefs
}

/** Every chat keeps its own session, so one that was open already takes over what another one chose. */
async function follow($: EngineInterface) {
  const prefs = await syncPrefs($)
  if (prefs) await showTheme($, prefs)
}

/** What the desktop app counts as a column, in pixels. */
const CELL = 8
/** How wide the chat is in the window, once the app has said. */
let chatWidth: number | undefined

const FOLLOW_MS = 3000
let isFollowing = false

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'wallpaper',
      description: 'Choose, tune or add a wallpaper',
      argumentHint: '[library | add <file> | off]',
      immediate: true,
    })
    const prefs = await begin($)
    if (!prefs.hasWelcomed && e.isInteractive) {
      $.ui.toast('Wallpapers are ready. Click Wallpaper at the top right of the chat, or type /wallpaper.')
      await savePrefs($, old => ({ ...old, hasWelcomed: true }))
    }
    return started
  })

  on('session.attach', async ($, e, next) => {
    const attached = await next(e)
    await attempt($, () => follow($))
    // Chats on one computer share the store, so a change made in one shows in all within seconds. A cloud chat has its own.
    if (!isFollowing && (await $.env.get('CLAUDE_CODE_REMOTE')) !== 'true') {
      isFollowing = true
      $.clock.every(FOLLOW_MS, () => void follow($).catch(() => undefined))
    }
    return attached
  })
  on('prompt.submit', async ($, e, next) => {
    await attempt($, () => follow($))
    return next(e)
  })

  // These three empty the session's state, and with it the wallpaper, until it is read again.
  on('classic.SessionStart', { source: ['clear', 'resume', 'fork'] }, async ($, e, next) => {
    await begin($)
    return next(e)
  })

  on('command.run', { command: 'wallpaper' }, async ($, e) => {
    const [, verb = '', rest = ''] = /^\s*(\S*)\s*([\s\S]*)$/.exec(e.args) ?? []
    if (verb === 'add') {
      await openSidebar($)
      await setView($, { tab: 'add' })
      if (rest.trim() === '') return { text: 'Choose a file in the Wallpaper menu.' }
      const title = await addWallpaper($, rest)
      return { text: title ? `${title} is now your wallpaper.` : (await readView($)).import.message }
    }
    if (verb === 'off') {
      await removeWallpaper($)
      return { text: 'Wallpaper turned off.' }
    }
    if (verb === 'library') {
      await openCatalogue($)
      return { text: 'Wallpaper library opened.' }
    }
    if (verb !== '') return { text: 'Try /wallpaper, /wallpaper library, /wallpaper add <file> or /wallpaper off.' }
    await openSidebar($)
    return { text: 'Wallpaper menu opened.' }
  })

  on('ui.pointer', async ($, e, next) => {
    const { launcher } = (await readPrefs($)).appearance
    if (e.surface === 'desktop' && e.scene === SCENE && launcher === 'corner' && isOnButton(e)) await attempt($, () => toggleSidebar($))
    return next(e)
  })

  on('ui.message', async ($, e, next) => {
    if (e.element === 'launcher') {
      await attempt($, () => toggleSidebar($))
      return next(e)
    }
    const slider = parseSliderKey(e.element)
    if (!slider || typeof e.data !== 'number') return next(e)
    const { scope, field } = slider
    const change = { [field]: e.data }
    if (scope === 'appearance' && field in APPEARANCE_RANGES) {
      await attempt($, () => setAppearance($, change as Partial<Appearance>))
    } else if (field in RANGES) {
      await attempt($, () => tweak($, scope, change as Partial<WallpaperSettings>))
    }
    return next(e)
  })

  // The app could not run the button or a slider: draw plain controls from now on.
  on('ui.fault', async ($, e, next) => {
    $.ui.log(`${e.element} failed to ${e.phase}: ${e.reason}`, { to: 'debug' })
    await setView($, { hasClients: false })
    return next(e)
  })

  // Beside the prompt no plain Button may be drawn, so without live elements it stands above the prompt.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const { launcher } = (await readPrefs($)).appearance
    if (e.surface !== 'desktop' || launcher !== 'beside' || e.props.hasSurvey || (await readView($)).hasClients) return next(e)
    const { Box, Button } = $.ui.resolve(e)
    return (
      <Box justifyContent="flex-end">
        <Button key="launcher" plain label="◢◣ Wallpaper" onPress={() => attempt($, () => toggleSidebar($))} />
      </Box>
    )
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    // The one place that says how wide the chat is, and it is asked again when a side panel opens or closes.
    const width = e.props.floatColumns * CELL
    if (e.surface === 'desktop' && width > 0 && width !== chatWidth) {
      chatWidth = width
      $.ui.log(`chat: ${e.props.floatColumns} columns, viewport ${JSON.stringify(e.viewport)}`, { to: 'debug' })
      $.ui.invalidate('ui.render')
    }
    const { launcher } = (await readPrefs($)).appearance
    if (e.surface !== 'desktop' || launcher !== 'beside' || !(await readView($)).hasClients) return next(e)
    const { Client } = $.ui.resolve(e)
    const { maxColumns } = e.props
    return maxColumns < 6 ? next(e) : <Client key="launcher" module="./launcher.tsx" props={{ isCompact: maxColumns < 17 }} />
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.props.plugin !== $.plugin.name || (e.surface !== 'desktop' && e.surface !== 'mobile')) return next(e)
    const prefs = await readPrefs($)
    const active = (await allWallpapers($, prefs)).find(one => one.id === prefs.active)
    const hasButton = e.surface === 'desktop' && prefs.appearance.launcher === 'corner'
    if (!active && !hasButton) return next(e)
    const { Svg } = $.ui.resolve(e)
    const width = e.surface === 'desktop' ? chatWidth : undefined
    const scene = active ? await drawScene($, active, prefs, width) : bare(width)
    return <Svg source={hasButton ? withButton(scene, width) : scene} alt={active ? `Wallpaper: ${active.title}` : 'Wallpaper button'} isInteractive />
  })

  on('ui.render', { component: 'Pane', requestId: 'wallpaper' }, ($, e) => sidebar($, e))
  on('ui.render', { component: 'Pane', requestId: 'wallpaper-library' }, ($, e) => catalogue($, e))
}
