import type { EngineInterface } from 'claude-code'

import type { ImportedWallpaper, LibraryEntry, Prefs, WallpaperSettings } from '../types'
import { decode } from './engine/decode'
import { renderSvg } from './engine/render'
import type { Scheme, Source } from './engine/render'
import { DEFAULT_WALLPAPER, wallpaperSettings } from './settings'

export type Wallpaper = {
  id: string
  title: string
  artist: string
  category: string
  tags: string[]
  entry?: LibraryEntry
  own?: ImportedWallpaper
}

/** The apps leave a scene over 131,072 characters blank, and count a little more than we write. */
const SCENE_BUDGET = 112_000
const COLUMNS = { eco: 110, balanced: 160, high: 200 } as const
const FILE_PIECE = 4 * 1024 * 1024

let library: LibraryEntry[] | undefined
let held: { id: string; source: Source } | undefined
let scene: { id: string; key: string; svg: string } | undefined
const previews = new Map<string, Preview>()
const PREVIEWS_KEPT = 48

export async function loadLibrary($: EngineInterface): Promise<LibraryEntry[]> {
  library ??= JSON.parse(await $.fs.read(`${$.plugin.root}/library/catalogue.json`)) as LibraryEntry[]
  return library
}

export async function allWallpapers($: EngineInterface, prefs: Prefs): Promise<Wallpaper[]> {
  const own = prefs.imports.map(one => ({
    id: one.id,
    title: one.title,
    artist: 'Added by you',
    category: 'own',
    tags: [one.fileName],
    own: one,
  }))
  const listed = (await loadLibrary($)).map(entry => ({
    id: entry.id,
    title: entry.title,
    artist: entry.artist,
    category: entry.category,
    tags: entry.tags,
    entry,
  }))
  return [...own, ...listed]
}

/** The defaults, then what suits the picture, then what the person changed. */
export const settingsOf = (wallpaper: Wallpaper, prefs: Prefs): WallpaperSettings =>
  wallpaperSettings({
    ...DEFAULT_WALLPAPER,
    ...(wallpaper.own && wallpaper.own.frames > 1 ? { motion: 'play' } : {}),
    ...wallpaper.entry?.settings,
    ...prefs.tweaks[wallpaper.id],
  })

export async function readBytes($: EngineInterface, path: string): Promise<Uint8Array> {
  const { size } = await $.fs.stat(path)
  const bytes = new Uint8Array(size)
  for (let offset = 0; offset < size; offset += FILE_PIECE) {
    const { base64 } = await $.fs.read(path, { as: 'bytes', offset, length: Math.min(FILE_PIECE, size - offset) })
    bytes.set(Uint8Array.fromBase64(base64).subarray(0, size - offset), offset)
  }
  return bytes
}

/** The mod's own folder in the person's Claude configuration; it outlives updates. */
export async function artFolder($: EngineInterface): Promise<string> {
  const folder = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
  if (!folder) throw new Error('There is nowhere to keep your wallpapers on this machine.')
  return `${folder}/art`
}

export async function ownFile($: EngineInterface, id: string) {
  return `${await artFolder($)}/${id}.rgb`
}


async function loadSource($: EngineInterface, wallpaper: Wallpaper): Promise<Source> {
  if (held?.id === wallpaper.id) return held.source
  const { own } = wallpaper
  let source: Source
  if (own) {
    const bytes = await readBytes($, await ownFile($, own.id))
    const size = own.width * own.height * 3
    if (bytes.length < size * own.frames) throw new Error('The saved picture is incomplete.')
    const frames = Array.from({ length: own.frames }, (_, i) => bytes.subarray(i * size, (i + 1) * size))
    source = { width: own.width, height: own.height, frames, durationMs: own.durationMs }
  } else {
    source = decode(await readBytes($, `${$.plugin.root}/library/art/${wallpaper.id}.png`))
  }
  // One decoded picture is kept, the last used: tuning redraws it many times.
  held = { id: wallpaper.id, source }
  return source
}

const schemesOf = (prefs: Prefs): Scheme[] =>
  prefs.appearance.scheme === 'auto' ? ['dark', 'light'] : [prefs.appearance.scheme]

/** What the person set for every wallpaper, applied over this one's own. */
function paced(own: WallpaperSettings, prefs: Prefs): WallpaperSettings {
  const { motion, behindText } = prefs.appearance
  const settings = behindText === 'column' ? own : { ...own, calm: 0 }
  return motion === 'off' ? { ...settings, motion: 'still' } : motion === 'gentle' ? { ...settings, speed: settings.speed / 2 } : settings
}

/** The full-window scene. The last one is kept, since a redraw often changes nothing in it. */
export async function drawScene($: EngineInterface, wallpaper: Wallpaper, prefs: Prefs, chatWidth?: number): Promise<string> {
  const settings = paced(settingsOf(wallpaper, prefs), prefs)
  const schemes = schemesOf(prefs)
  const isRevealed = prefs.appearance.isFading && prefs.appearance.motion !== 'off'
  const key = JSON.stringify([wallpaper.id, settings, schemes, isRevealed, chatWidth])
  if (scene?.key === key) return scene.svg
  // Fade only a wallpaper that has just arrived: a tweak should land at once.
  const isNew = scene?.id !== wallpaper.id
  const svg = renderSvg(await loadSource($, wallpaper), {
    settings,
    columns: COLUMNS[settings.quality],
    budget: SCENE_BUDGET,
    schemes,
    isRevealed: isRevealed && isNew,
    chatWidth,
  })
  scene = { id: wallpaper.id, key, svg }
  return svg
}

/** What a preview is made of; two that share a key are the same drawing. */
const previewKey = (wallpaper: Wallpaper, prefs: Prefs, size: PreviewSize) =>
  JSON.stringify([size, wallpaper.id, paced(settingsOf(wallpaper, prefs), prefs), schemesOf(prefs)])

export type PreviewSize = 'card' | 'hero'
/** Drawn, still to be drawn, or a picture that cannot be read. */
export type Preview = { svg: string } | 'loading' | 'broken'

/**
 * Small drawings for the panes: `card` is still, `hero` moves.
 *
 * Draws for up to `budgetMs` and leaves the rest as `loading`, so a page of
 * cards appears at once and fills in: ask again while any is loading.
 */
export async function drawPreviews(
  $: EngineInterface,
  wallpapers: readonly Wallpaper[],
  prefs: Prefs,
  size: PreviewSize,
  budgetMs = 200,
): Promise<Preview[]> {
  const until = Date.now() + budgetMs
  let isFirst = true
  const drawn: Preview[] = []
  for (const wallpaper of wallpapers) {
    const key = previewKey(wallpaper, prefs, size)
    let kept = previews.get(key)
    if (kept === undefined) {
      if (!isFirst && Date.now() > until) {
        drawn.push('loading')
        continue
      }
      isFirst = false
      kept = await drawPreview($, wallpaper, prefs, size).catch(() => 'broken' as const)
    }
    // Re-inserting keeps the map in order of use.
    previews.delete(key)
    previews.set(key, kept)
    drawn.push(kept)
  }
  for (const key of previews.keys()) {
    if (previews.size <= PREVIEWS_KEPT) break
    previews.delete(key)
  }
  return drawn
}

async function drawPreview($: EngineInterface, wallpaper: Wallpaper, prefs: Prefs, size: PreviewSize): Promise<Preview> {
  const isCard = size === 'card'
  const before = held
  const source = await loadSource($, wallpaper)
  // A page of cards should not evict the picture being tuned.
  if (isCard && before) held = before
  const svg = renderSvg(source, {
    settings: { ...paced(settingsOf(wallpaper, prefs), prefs), calm: 0, ...(isCard ? { opacity: 100 } : {}) },
    columns: isCard ? 88 : 116,
    budget: isCard ? 36_000 : 100_000,
    // One scheme on a card, dark unless the person chose light: it buys twice the detail for the size.
    schemes: isCard ? schemesOf(prefs).slice(0, 1) : schemesOf(prefs),
    isStill: isCard,
  })
  return { svg: svg.replace('width="100%" height="100%"', isCard ? 'width="480" height="300"' : 'width="880" height="550"') }
}

export function forget(id: string) {
  if (held?.id === id) held = undefined
  if (scene?.id === id) scene = undefined
  for (const key of previews.keys()) if (key.includes(`"${id}"`)) previews.delete(key)
}
