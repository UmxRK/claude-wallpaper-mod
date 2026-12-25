import type { EngineInterface, ThemeStyle } from 'claude-code'

import type { Appearance, Prefs, WallpaperSettings } from '../types'
import { allWallpapers, forget, ownFile } from './art'
import { chooseFile, importFile } from './import'
import { DEFAULT_APPEARANCE, appearanceSettings, wallpaperSettings } from './settings'
import { loadPrefs, savePrefs, setView, readView } from './store'

export const SIDEBAR = 'wallpaper'
export const CATALOGUE = 'wallpaper-library'
export const SCENE = 'wallpaper'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Runs what a control does, and says so in the app when it fails. */
export async function attempt($: EngineInterface, work: () => Promise<unknown>) {
  try {
    await work()
  } catch (error) {
    $.ui.toast(`Wallpaper: ${messageOf(error)}`)
  }
}

/** A soft patch behind each run of words. The app offers nothing finer: no blur, and no shape that follows the letters. */
const PATCH: ThemeStyle['ToolUse'] = { backgroundColor: 'surface-0', radius: 10, paddingX: 8, paddingY: 2, shadow: { blur: 14, color: 'surface-0' } }
const WORDS: ThemeStyle = { AssistantMessage: PATCH, ToolUse: PATCH }

/** Puts the active wallpaper behind the conversation, or takes ours away. */
export async function showTheme($: EngineInterface, { active, appearance }: Prefs): Promise<string | null> {
  if (active === null && appearance.launcher !== 'corner') {
    await $.theme.clear()
    return null
  }
  const { behindText, blur, panelOpacity, tint, scheme } = appearance
  const theme = (kind: Appearance['behindText']) => ({
    backdrop: {
      scene: SCENE,
      // Clear glass, not `false`: that would leave the panels to the app, its own band behind the text among them.
      glass: active !== null && (kind === 'column' ? { blur, opacity: panelOpacity / 100, ...(tint === 'auto' ? {} : { tint }) } : { blur: 0, opacity: 0 }),
    },
    ...(kind === 'words' && active !== null ? { style: WORDS } : {}),
    ...(scheme === 'auto' || active === null ? {} : { overrideColorScheme: scheme }),
  })
  // An app too old for `style` refuses the whole theme: the column is the readable way back.
  const result = await $.theme.set(theme(behindText)).catch(error => {
    if (behindText !== 'words') throw error
    return $.theme.set(theme('column'))
  })
  return result.isDrawn || active === null ? null : result.reason
}

export async function openSidebar($: EngineInterface) {
  const prefs = await loadPrefs($) // another session may have changed them
  const { isPlaced } = await $.ui.open({
    id: SIDEBAR,
    title: 'Wallpaper',
    columns: 46,
    ...(prefs.appearance.sidebar === 'clear' ? { backgroundColor: 'transparent' } : {}),
  })
  if (!isPlaced) $.ui.toast('There is no room for the wallpaper menu here. Type /wallpaper to open it anyway.')
}

export async function openCatalogue($: EngineInterface) {
  await loadPrefs($)
  const { query, searchField } = await readView($)
  await setView($, { searchField: { ...searchField, text: query } })
  await $.ui.open({ id: CATALOGUE, title: 'Wallpaper library', placement: 'full', closeOnEscape: true, focus: true })
}


export async function toggleSidebar($: EngineInterface) {
  const isOpen = (await $.ui.panes()).some(pane => pane.id === SIDEBAR && pane.isShown)
  await (isOpen ? $.ui.close({ id: SIDEBAR }) : openSidebar($))
}

export async function applyWallpaper($: EngineInterface, id: string) {
  const known = (await allWallpapers($, await loadPrefs($))).find(one => one.id === id)
  if (!known) throw new Error('That wallpaper is no longer in your library.')
  const prefs = await savePrefs($, old => ({
    ...old,
    active: id,
    recent: [id, ...old.recent.filter(one => one !== id)].slice(0, 12),
  }))
  const notice = await showTheme($, prefs)
  await setView($, { notice })
  $.ui.toast(notice ? `${known.title} is chosen, but it cannot be shown here: ${notice}` : `${known.title} is now your wallpaper`)
}

/** Applies any wallpaper but the one that is on. */
export async function surprise($: EngineInterface) {
  const prefs = await loadPrefs($)
  const others = (await allWallpapers($, prefs)).filter(one => one.id !== prefs.active)
  const pick = others[Math.floor(Math.random() * others.length)]
  if (pick) await applyWallpaper($, pick.id)
}

export async function removeWallpaper($: EngineInterface) {
  const prefs = await savePrefs($, old => ({ ...old, active: null }))
  await showTheme($, prefs)
  await setView($, { notice: null })
  $.ui.toast('Wallpaper turned off. Its settings are kept.')
}

export function toggleFavourite($: EngineInterface, id: string) {
  return savePrefs($, old => ({
    ...old,
    favourites: old.favourites.includes(id) ? old.favourites.filter(one => one !== id) : [id, ...old.favourites],
  }))
}


export function tweak($: EngineInterface, id: string, change: Partial<WallpaperSettings>) {
  return savePrefs($, old => {
    const checked = wallpaperSettings({ ...old.tweaks[id], ...change })
    const next = Object.fromEntries(
      Object.keys(change).map(key => [key, checked[key as keyof WallpaperSettings]]),
    ) as Partial<WallpaperSettings>
    return { ...old, tweaks: { ...old.tweaks, [id]: { ...old.tweaks[id], ...next } } }
  })
}


/** Forgets the person's changes to these settings, or to all of them. */
export function resetTweaks($: EngineInterface, id: string, keys?: readonly (keyof WallpaperSettings)[]) {
  return savePrefs($, old => {
    const left = keys ? Object.fromEntries(Object.entries(old.tweaks[id] ?? {}).filter(([key]) => !keys.includes(key as never))) : {}
    const { [id]: _, ...others } = old.tweaks
    return { ...old, tweaks: Object.keys(left).length > 0 ? { ...others, [id]: left } : others }
  })
}


export async function setAppearance($: EngineInterface, change: Partial<Appearance>) {
  const prefs = await savePrefs($, old => ({ ...old, appearance: appearanceSettings({ ...old.appearance, ...change }) }))
  await setView($, { notice: await showTheme($, prefs) })
  if ('sidebar' in change) await openSidebar($) // the pane's own background is set as it opens
}

export async function resetAppearance($: EngineInterface) {
  await setAppearance($, DEFAULT_APPEARANCE)
  $.ui.toast('Appearance is back to its defaults')
}


/** Everything but the library and the imported files goes back to how it came. */
export async function resetEverything($: EngineInterface) {
  const prefs = await savePrefs($, old => ({
    ...old,
    active: null,
    favourites: [],
    recent: [],
    tweaks: {},
    appearance: DEFAULT_APPEARANCE,
    category: 'all',
    sort: 'featured',
    clipSeconds: 4,
  }))
  await showTheme($, prefs)
  await setView($, { notice: null })
  $.ui.toast('All wallpaper settings were reset. Your imported wallpapers are kept.')
}

async function isBusy($: EngineInterface) {
  return ['picking', 'converting'].includes((await readView($)).import.phase)
}


/** Converts a file, adds it to the library and applies it. Resolves to the new title. */
export async function addWallpaper($: EngineInterface, path: string): Promise<string | undefined> {
  if ((await readView($)).import.phase === 'converting') return undefined
  await setView($, { import: { phase: 'converting', message: 'Reading and converting your file…' } })
  try {
    const { clipSeconds } = await loadPrefs($)
    const added = await importFile($, path, clipSeconds)
    await savePrefs($, old => ({ ...old, imports: [added, ...old.imports] }))
    await applyWallpaper($, added.id)
    const what = added.frames > 1 ? `${added.frames} frames` : 'a still picture'
    await setView($, { selected: added.id, import: { phase: 'done', message: `${added.title} was converted (${what}) and applied.` } })
    return added.title
  } catch (error) {
    await setView($, { import: { phase: 'error', message: messageOf(error) } })
    return undefined
  }
}

export async function pickWallpaper($: EngineInterface) {
  if (await isBusy($)) return
  await setView($, { import: { phase: 'picking', message: 'Choose a file in the window that just opened…' } })
  try {
    const path = await chooseFile($)
    if (path === undefined) await setView($, { import: { phase: 'idle', message: '' } })
    else await addWallpaper($, path)
  } catch (error) {
    await setView($, { import: { phase: 'error', message: messageOf(error) } })
  }
}

export function renameWallpaper($: EngineInterface, id: string, text: string) {
  const title = text.replace(/\s+/g, ' ').trim().slice(0, 60)
  if (title === '') throw new Error('A wallpaper needs a name.')
  return savePrefs($, old => ({ ...old, imports: old.imports.map(one => (one.id === id ? { ...one, title } : one)) }))
}


export async function deleteWallpaper($: EngineInterface, id: string) {
  const wasActive = (await loadPrefs($)).active === id
  const prefs = await savePrefs($, old => {
    const { [id]: _, ...tweaks } = old.tweaks
    return {
      ...old,
      active: old.active === id ? null : old.active,
      favourites: old.favourites.filter(one => one !== id),
      recent: old.recent.filter(one => one !== id),
      imports: old.imports.filter(one => one.id !== id),
      tweaks,
    }
  })
  forget(id)
  if (wasActive) await showTheme($, prefs)
  await setView($, { selected: null })
  await $.fs.remove(await ownFile($, id)).catch(() => undefined) // already gone is as good
  $.ui.toast('Wallpaper deleted. Your original file was not touched.')
}
