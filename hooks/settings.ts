/** Everything a person can set, each with its range and default, in tables the UI draws from. */

import type { Appearance, WallpaperSettings } from '../types'

export type { Appearance, WallpaperSettings }

export type Range = { label: string; min: number; max: number; step: number; unit: string }
export type Choice = { value: string; label: string }

export const DEFAULT_WALLPAPER: WallpaperSettings = {
  opacity: 90,
  brightness: 100,
  contrast: 110,
  glow: 80,
  calm: 40,
  colorMode: 'original',
  colorA: '#e8b88a',
  colorB: '#5b7cfa',
  saturation: 120,
  scale: 100,
  positionX: 50,
  positionY: 50,
  motion: 'shimmer',
  speed: 100,
  glyphs: 'atmosphere',
  customGlyphs: '',
  density: 90,
  detail: 50,
  quality: 'balanced',
}

export const DEFAULT_APPEARANCE: Appearance = {
  behindText: 'column',
  blur: 18,
  panelOpacity: 68,
  tint: 'auto',
  sidebar: 'frosted',
  scheme: 'auto',
  motion: 'full',
  isFading: true,
  launcher: 'corner',
}

/** One-press styles, for whoever would rather not touch a slider. */
export const PRESETS: { label: string; settings: Partial<WallpaperSettings> }[] = [
  { label: 'Subtle', settings: { opacity: 55, glow: 45, calm: 70, saturation: 90 } },
  { label: 'Balanced', settings: { opacity: 90, glow: 80, calm: 40, saturation: 120 } },
  { label: 'Vivid', settings: { opacity: 100, glow: 100, calm: 0, saturation: 140 } },
]

const percent = (label: string, min = 0, max = 100, step = 5): Range => ({ label, min, max, step, unit: '%' })

export const RANGES = {
  opacity: percent('Opacity', 10),
  brightness: percent('Brightness', 50, 150),
  contrast: percent('Contrast', 50, 200),
  glow: percent('Background colour'),
  calm: percent('Fade behind the text', 0, 90),
  saturation: percent('Saturation', 0, 200),
  scale: percent('Zoom', 100, 300),
  positionX: percent('Move left or right'),
  positionY: percent('Move up or down'),
  speed: percent('Speed', 25, 300),
  density: percent('How many characters', 5),
  detail: percent('Outlines'),
} satisfies Partial<Record<keyof WallpaperSettings, Range>>

export const APPEARANCE_RANGES = {
  blur: { label: 'Blur strength', min: 0, max: 64, step: 2, unit: 'px' },
  panelOpacity: percent('Blur darkness', 20),
} satisfies Partial<Record<keyof Appearance, Range>>

export const CHOICES = {
  colorMode: [
    { value: 'original', label: 'Original' },
    { value: 'mono', label: 'Single ink' },
    { value: 'duotone', label: 'Two inks' },
  ],
  motion: [
    { value: 'still', label: 'Still' },
    { value: 'shimmer', label: 'Shimmer' },
    { value: 'drift', label: 'Slow drift' },
    { value: 'play', label: 'Play frames' },
  ],
  glyphs: [
    { value: 'atmosphere', label: 'Atmosphere' },
    { value: 'dots', label: 'Dots' },
    { value: 'lines', label: 'Fine lines' },
    { value: 'classic', label: 'Classic letters' },
    { value: 'blocks', label: 'Soft blocks' },
    { value: 'binary', label: 'Binary' },
    { value: 'custom', label: 'My characters' },
  ],
  quality: [
    { value: 'eco', label: 'Light' },
    { value: 'balanced', label: 'Balanced' },
    { value: 'high', label: 'Fine' },
  ],
} satisfies Partial<Record<keyof WallpaperSettings, Choice[]>>

export const APPEARANCE_CHOICES = {
  behindText: [
    { value: 'column', label: 'Whole column' },
    { value: 'words', label: 'Just the text' },
    { value: 'none', label: 'None' },
  ],
  sidebar: [
    { value: 'frosted', label: 'Frosted' },
    { value: 'clear', label: 'Clear' },
  ],
  scheme: [
    { value: 'auto', label: 'Follow the app' },
    { value: 'dark', label: 'Always dark' },
    { value: 'light', label: 'Always light' },
  ],
  motion: [
    { value: 'full', label: 'Full' },
    { value: 'gentle', label: 'Half speed' },
    { value: 'off', label: 'Off' },
  ],
  launcher: [
    { value: 'corner', label: 'Top right of the chat' },
    { value: 'beside', label: 'Beside the message box' },
    { value: 'hidden', label: 'Hidden' },
  ],
  tint: [
    { value: 'auto', label: 'App colour' },
    { value: '#0f1420', label: 'Midnight' },
    { value: '#1d1712', label: 'Umber' },
    { value: '#121a16', label: 'Forest' },
    { value: '#f6f1e7', label: 'Paper' },
    { value: '#eef2f8', label: 'Mist' },
  ],
} satisfies Partial<Record<keyof Appearance, Choice[]>>

export const INKS: Choice[] = [
  { value: '#e8b88a', label: 'Amber' },
  { value: '#d97757', label: 'Clay' },
  { value: '#f08fb0', label: 'Rose' },
  { value: '#a78bfa', label: 'Violet' },
  { value: '#5b7cfa', label: 'Indigo' },
  { value: '#56c8d8', label: 'Cyan' },
  { value: '#6fcf97', label: 'Jade' },
  { value: '#d8dee9', label: 'Silver' },
]

const isHex = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

/** Fills what is missing and drops what is out of range, so an old or hand-edited store still loads. */
function normalize<T extends object>(
  input: unknown,
  defaults: T,
  ranges: Record<string, Range>,
  choices: Record<string, Choice[]>,
): T {
  const given = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const entries = Object.entries(defaults).map(([key, fallback]) => {
    const value = given[key]
    const range = ranges[key]
    if (typeof value !== typeof fallback) return [key, fallback]
    if (range) {
      return [key, Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value as number)) : fallback]
    }
    if (choices[key]) return [key, choices[key].some(one => one.value === value) ? value : fallback]
    if (key === 'colorA' || key === 'colorB') return [key, isHex(value) ? value : fallback]
    if (key === 'customGlyphs') return [key, cleanGlyphs(value as string)]
    return [key, value]
  })
  return Object.fromEntries(entries) as T
}

/** Printable, single-width characters only: anything else breaks the grid or the SVG. */
export const cleanGlyphs = (text: string) => text.replace(/[^\u0021-\u007e\u00a1-\u024f\u2010-\u259f\u25cf]/g, '').slice(0, 16)

export const wallpaperSettings = (input: unknown) =>
  normalize(input, DEFAULT_WALLPAPER, RANGES, CHOICES as Record<string, Choice[]>)
export const appearanceSettings = (input: unknown) => {
  // Up to 1.2 this was a switch, `isFrosted`.
  const wasOff = (input as { isFrosted?: unknown } | null | undefined)?.isFrosted === false
  return normalize(wasOff ? { behindText: 'none', ...(input as object) } : input, DEFAULT_APPEARANCE, APPEARANCE_RANGES, APPEARANCE_CHOICES as Record<string, Choice[]>)
}
