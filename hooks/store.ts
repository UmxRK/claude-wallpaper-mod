import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { ImportedWallpaper, Prefs, Sort, View, WallpaperSettings } from '../types'
import { DEFAULT_APPEARANCE, appearanceSettings, wallpaperSettings } from './settings'

const KEY = 'prefs'

export const EMPTY_PREFS: Prefs = {
  active: null,
  favourites: [],
  recent: [],
  tweaks: {},
  appearance: DEFAULT_APPEARANCE,
  imports: [],
  category: 'all',
  sort: 'featured',
  clipSeconds: 4,
  hasWelcomed: false,
}

export const EMPTY_VIEW: View = {
  tab: 'wallpaper',
  group: 'look',
  selected: null,
  query: '',
  searchField: { id: 0, text: '' },
  page: 0,
  confirm: null,
  import: { phase: 'idle', message: '' },
  notice: null,
  hasClients: true,
}

const prefsAtom = atom({ plugin: 'wallpaper', key: 'prefs' } as const, EMPTY_PREFS, { shape: 'prefs-1' })
const viewAtom = atom({ plugin: 'wallpaper', key: 'view' } as const, EMPTY_VIEW, { shape: 'view-4' })

const strings = (value: unknown) => (Array.isArray(value) ? value.filter(one => typeof one === 'string') : [])
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isImport = (value: unknown): value is ImportedWallpaper =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  /^own-[a-z0-9]+$/.test(value.id) && // it names a file
  typeof value.title === 'string' &&
  typeof value.fileName === 'string' &&
  [value.width, value.height, value.frames].every(n => Number.isInteger(n) && (n as number) > 0) &&
  typeof value.durationMs === 'number' &&
  typeof value.addedAt === 'number'

/** Reads whatever the store holds into prefs that are safe to use. */
export function parsePrefs(value: unknown): Prefs {
  const raw = isRecord(value) ? value : {}
  const tweaks: Prefs['tweaks'] = {}
  for (const [id, one] of Object.entries(isRecord(raw.tweaks) ? raw.tweaks : {})) {
    if (!isRecord(one)) continue
    const full = wallpaperSettings(one)
    tweaks[id] = Object.fromEntries(Object.entries(full).filter(([key]) => key in one)) as Partial<WallpaperSettings>
  }
  return {
    active: typeof raw.active === 'string' ? raw.active : null,
    favourites: strings(raw.favourites),
    recent: strings(raw.recent).slice(0, 12),
    tweaks,
    appearance: appearanceSettings(raw.appearance),
    imports: Array.isArray(raw.imports) ? raw.imports.filter(isImport) : [],
    category: typeof raw.category === 'string' ? raw.category : 'all',
    sort: (['featured', 'title', 'artist', 'recent'] as Sort[]).find(one => one === raw.sort) ?? 'featured',
    clipSeconds: [2, 4, 8, 16].find(one => one === raw.clipSeconds) ?? 4,
    hasWelcomed: raw.hasWelcomed === true,
  }
}

/** Brings what is on disk into the session, which another session may have changed. */
export async function loadPrefs($: EngineInterface): Promise<Prefs> {
  const prefs = parsePrefs(await $.store.get(KEY))
  await update($, prefsAtom, () => prefs)
  return prefs
}

/** Takes over what another chat has changed since. Resolves to the new prefs, or to nothing when all is as it was. */
export async function syncPrefs($: EngineInterface): Promise<Prefs | undefined> {
  const prefs = parsePrefs(await $.store.get(KEY))
  if (JSON.stringify(prefs) === JSON.stringify(await readPrefs($))) return undefined
  await update($, prefsAtom, () => prefs)
  return prefs
}

/** Changes the prefs on disk, then in the session. Sessions share the store, so a lost race is tried again. */
export async function savePrefs($: EngineInterface, change: (prefs: Prefs) => Prefs): Promise<Prefs> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { value, version } = await $.store.get(KEY, { isVersioned: true })
    const next = change(parsePrefs(value))
    const { isSet } = await $.store.set(KEY, next, { ifVersion: version })
    if (isSet) {
      await update($, prefsAtom, () => next)
      return next
    }
  }
  throw new Error('The settings are being changed by another session. Try again.')
}

export function setView($: EngineInterface, change: Partial<View>) {
  return update($, viewAtom, view => ({ ...view, confirm: null, ...change }))
}

/** Reading while drawing also redraws on the next change. */
export function readPrefs($: EngineInterface): Promise<Prefs> {
  return read($, prefsAtom)
}

export function readView($: EngineInterface): Promise<View> {
  return read($, viewAtom)
}
