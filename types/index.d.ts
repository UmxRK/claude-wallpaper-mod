/** The values this mod keeps, and the shapes its modules share. */

export type WallpaperSettings = {
  opacity: number
  brightness: number
  contrast: number
  glow: number
  calm: number
  colorMode: 'original' | 'mono' | 'duotone'
  colorA: string
  colorB: string
  saturation: number
  scale: number
  positionX: number
  positionY: number
  motion: 'still' | 'shimmer' | 'drift' | 'play'
  speed: number
  glyphs: string
  customGlyphs: string
  density: number
  detail: number
  quality: 'eco' | 'balanced' | 'high'
}

export type Appearance = {
  /** What the app blurs so the words stay readable: their whole column, the words alone, or nothing. */
  behindText: 'column' | 'words' | 'none'
  blur: number
  panelOpacity: number
  tint: string
  sidebar: 'frosted' | 'clear'
  scheme: 'auto' | 'dark' | 'light'
  motion: 'full' | 'gentle' | 'off'
  isFading: boolean
  launcher: 'corner' | 'beside' | 'hidden'
}

/** One entry of library/catalogue.json. */
export type LibraryEntry = {
  id: string
  title: string
  artist: string
  category: string
  tags: string[]
  license: string
  licenseUrl: string
  source: string
  sourceUrl: string
  /** Where tools/build-library.mjs downloads the picture from. */
  image: string
  /** Fractions cut off each side before use: left, top, right, bottom. */
  crop?: [number, number, number, number]
  /** Settings that suit this picture better than the defaults. */
  settings?: Partial<WallpaperSettings>
}

export type ImportedWallpaper = {
  id: string
  title: string
  fileName: string
  width: number
  height: number
  frames: number
  durationMs: number
  addedAt: number
}

export type Sort = 'featured' | 'title' | 'artist' | 'recent'

/** Everything that survives a restart. */
export type Prefs = {
  active: string | null
  favourites: string[]
  recent: string[]
  tweaks: Record<string, Partial<WallpaperSettings>>
  appearance: Appearance
  imports: ImportedWallpaper[]
  category: string
  sort: Sort
  clipSeconds: number
  hasWelcomed: boolean
}

export type ImportState = {
  phase: 'idle' | 'picking' | 'converting' | 'done' | 'error'
  message: string
}

/** What the panes show now; it ends with the session. */
export type View = {
  tab: 'wallpaper' | 'browse' | 'add' | 'settings'
  group: 'look' | 'colour' | 'characters' | 'layout' | 'motion'
  selected: string | null
  query: string
  /** What the search field starts from. Drawing `query` back while someone types would undo their last letters. */
  searchField: { id: number; text: string }
  page: number
  confirm: string | null
  import: ImportState
  /** Why no surface draws the backdrop, when none does. */
  notice: string | null
  /** Whether the app runs this mod's own live elements. A cloud session's page runs none. */
  hasClients: boolean
}

declare module 'claude-code' {
  interface PluginState {
    wallpaper: { prefs: Shaped<Prefs>; view: Shaped<View> }
  }
}
