import { expect, test } from 'claude-code/testing'

import { bare, withButton } from '../hooks/corner'
import { decode, sniff, shrink } from '../hooks/engine/decode'
import { GLYPHS, renderSvg } from '../hooks/engine/render'
import type { RenderOptions, Source } from '../hooks/engine/render'
import { DEFAULT_WALLPAPER, RANGES, cleanGlyphs, wallpaperSettings } from '../hooks/settings'
import { cleanPath } from '../hooks/import'
import { parsePrefs } from '../hooks/store'
import { GIF, PNG, bytesOf, text } from './fixtures'

const at = ({ frames, width }: Source, x: number, y: number, frame = 0) =>
  [...frames[frame]!.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)]

/** A bright disc on a dark sky, with some texture to draw. */
function moon(width = 320, height = 200, frames = 1): Source {
  return {
    width,
    height,
    durationMs: frames > 1 ? 1000 : 0,
    frames: Array.from({ length: frames }, (_, f) => {
      const rgb = new Uint8Array(width * height * 3)
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const isMoon = Math.hypot(x - width / 2 - f * 6, y - height / 2) < height / 4
          rgb.set(isMoon ? [240, 220, 180] : [10 + (y >> 3), 16 + (x >> 4), 50 + ((x * y) % 13)], (y * width + x) * 3)
        }
      return rgb
    }),
  }
}

const draw = (change: Partial<RenderOptions['settings']> = {}, options: Partial<RenderOptions> = {}, source = moon()) =>
  renderSvg(source, { settings: { ...DEFAULT_WALLPAPER, ...change }, columns: 120, budget: 112_000, schemes: ['dark'], ...options })

const glyphsIn = (svg: string) => svg.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '').replace(/\s/g, '').length

/** What the desktop app refuses in a backdrop, as its contract lists it. */
function expectSafe(svg: string) {
  expect(svg.length).toBeLessThan(131_072)
  expect(/data:|base64|<image|feImage|foreignObject|@font-face|@import|<\?|<!DOCTYPE|CDATA/i.test(svg)).toBe(false)
  expect(/\/\*|@[a-z]|[a-z]:[^:]*$/i.test(svg.replace(/<[^>]+>/g, '\n').replace(/^.*[{}].*$/gm, ''))).toBe(false)
  expect(/url\((?!#)|href="(?!#)/.test(svg)).toBe(false)
  expect(/&(?!amp;|lt;|gt;|quot;|apos;)/.test(svg)).toBe(false)
  for (const [style] of svg.matchAll(/<style>[\s\S]*?<\/style>/g)) expect(style.includes('\\')).toBe(false)
  for (const [tag] of svg.matchAll(/<[a-zA-Z][^>]*>/g)) {
    expect(/^<[\w:-]+(\s+[\w:-]+="[^"<>\\]*")*\s*\/?>$/.test(tag)).toBe(true)
  }
}

test('a PNG and a GIF decode to their pixels', () => {
  const png = decode(bytesOf(PNG))
  expect([png.width, png.height, png.frames.length]).toEqual([16, 10, 1])
  expect(at(png, 5, 3)).toEqual([80, 75, 45])
  expect(at(png, 15, 9)).toEqual([240, 225, 149])

  const gif = decode(bytesOf(GIF))
  expect(gif.frames.length).toBe(3)
  expect(gif.durationMs).toBe(300)
  expect([0, 1, 2].map(frame => at(gif, 7, 7, frame))).toEqual([[255, 0, 0], [0, 255, 0], [0, 0, 255]])
})

test('what ffmpeg writes decodes as frames', () => {
  const frame = [...text('P6\n2 1\n255\n'), 1, 2, 3, 4, 5, 6]
  const source = decode(new Uint8Array([...frame, ...frame]))
  expect([source.width, source.height, source.frames.length]).toEqual([2, 1, 2])
  expect(at(source, 1, 0, 1)).toEqual([4, 5, 6])
})

test('a damaged or unknown file is refused, not drawn', () => {
  expect(() => decode(bytesOf(PNG).subarray(0, 60))).toThrow()
  expect(() => decode(bytesOf(GIF).subarray(0, 40))).toThrow()
  expect(() => decode(text('not a picture'))).toThrow()
  expect(sniff(text('not a picture'))).toBe('other')
})

test('every style, colour mode and motion makes a scene the app accepts', () => {
  for (const glyphs of Object.keys(GLYPHS)) expectSafe(draw({ glyphs }))
  expectSafe(draw({ glyphs: 'custom', customGlyphs: '<&>"' }))
  expectSafe(draw({ glyphs: 'custom', customGlyphs: '/*', density: 100 }))
  for (const colorMode of ['original', 'mono', 'duotone'] as const) expectSafe(draw({ colorMode }, { schemes: ['dark', 'light'] }))
  for (const motion of ['still', 'shimmer', 'drift'] as const) expectSafe(draw({ motion }, { isRevealed: true }))
  expectSafe(draw({ motion: 'play' }, {}, moon(320, 200, 16)))
})

test('a scene keeps within its budget at the finest settings', () => {
  const svg = draw({ density: 100, detail: 100, quality: 'high' }, { columns: 200, budget: 60_000, schemes: ['dark', 'light'] })
  expect(svg.length <= 60_000).toBe(true)
})

test('density changes how much is drawn, and a middling one leaves much of it empty', () => {
  const hills = moon()
  hills.frames[0]!.forEach((_, i, rgb) => (rgb[i] = 128 + 60 * Math.sin(i / 700) + 60 * Math.sin(i / 9000)))
  const count = (density: number) => glyphsIn(draw({ density }, {}, hills))
  expect(count(20)).toBeLessThan(count(50))
  expect(count(50)).toBeLessThan(count(90))
  const cells = 120 * Math.round((120 * 10) / 1.6 / 17)
  expect(count(50) / cells).toBeLessThan(0.6)
})

test('the whole picture is drawn, whatever its shape', () => {
  for (const [width, height] of [[600, 150], [150, 600], [320, 200]] as const) {
    // Dark all over but for a lit patch in each corner: a crop on any side would lose two.
    const frame = new Uint8Array(width * height * 3)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (Math.min(x, width - 1 - x) < 20 && Math.min(y, height - 1 - y) < 20) frame.fill(230, (y * width + x) * 3, (y * width + x) * 3 + 3)
    const svg = draw({ motion: 'still' }, {}, { width, height, durationMs: 0, frames: [frame] })
    const [, w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)!.map(Number)
    expect(Math.abs(w! / h! / (width / height) - 1)).toBeLessThan(0.1)
    const lines = [...svg.matchAll(/<text x="(\d+)" y="(\d+)" textLength="(\d+)"/g)].map(one => one.slice(1).map(Number))
    for (const rows of [lines.filter(one => one[1]! < h! * 0.15), lines.filter(one => one[1]! > h! * 0.85)]) {
      expect(Math.min(...rows.map(one => one[0]!)) / w!).toBeLessThan(0.05)
      expect(Math.max(...rows.map(one => one[0]! + one[2]!)) / w!).toBeGreaterThan(0.95)
    }
  }
})

test('the button is safe to draw over any scene', () => {
  expectSafe(withButton(bare(1312), 1312))
  expectSafe(withButton(draw({}, { chatWidth: 1312 }), 1312))
})

test('a still wallpaper has no animation at all', () => {
  expect(/animation|@keyframes/.test(draw({ motion: 'still' }))).toBe(false)
  expect(/animation|@keyframes/.test(draw({}, { isStill: true }))).toBe(false)
  expect(/@keyframes/.test(draw({ motion: 'shimmer' }))).toBe(true)
})

test('settings out of range are pulled in, and unknown ones dropped', () => {
  const settings = wallpaperSettings({ opacity: 900, density: 'lots', motion: 'explode', colorA: 'url(#x)', junk: 1 })
  expect(settings.opacity).toBe(RANGES.opacity.max)
  expect(settings.density).toBe(DEFAULT_WALLPAPER.density)
  expect(settings.motion).toBe(DEFAULT_WALLPAPER.motion)
  expect(settings.colorA).toBe(DEFAULT_WALLPAPER.colorA)
  expect('junk' in settings).toBe(false)
  expect(cleanGlyphs(' .:\u0000漢+😀')).toBe('.:+')
})

test('a store written by hand or by an older version still loads', () => {
  for (const value of [undefined, null, 'x', [], { imports: [{ id: '../../etc' }], tweaks: { a: 3 }, appearance: { blur: -5 } }]) {
    const prefs = parsePrefs(value)
    expect(prefs.imports).toEqual([])
    expect(prefs.tweaks).toEqual({})
    expect(prefs.appearance.blur >= 0).toBe(true)
  }
  expect(parsePrefs({ tweaks: { a: { density: 999 } } }).tweaks).toEqual({ a: { density: 100 } })
})

test('the old blur switch becomes the new choice', () => {
  expect(parsePrefs({ appearance: { isFrosted: false } }).appearance.behindText).toBe('none')
  expect(parsePrefs({ appearance: { isFrosted: true } }).appearance.behindText).toBe('column')
})

test('a pasted path is understood', () => {
  expect(cleanPath(' "~/My Pictures/a.png" ', '/home/me', 'linux')).toBe('/home/me/My Pictures/a.png')
  expect(cleanPath('/tmp/a\\ b.gif', undefined, 'macos')).toBe('/tmp/a b.gif')
  expect(cleanPath('file:///tmp/a%20b.gif', undefined, 'macos')).toBe('/tmp/a b.gif')
  expect(cleanPath('file:///C:/a%20b.gif', undefined, 'windows')).toBe('C:/a b.gif')
  expect(cleanPath('C:\\Users\\me\\a.gif', undefined, 'windows')).toBe('C:\\Users\\me\\a.gif')
})

test('a long, tall clip still fits the 4 MiB the app writes to a file', () => {
  const small = shrink({ width: 320, height: 568, rgb: new Uint8Array(320 * 568 * 3) }, 16)
  expect(small.rgb.length * 16 <= 4 * 1024 * 1024).toBe(true)
  expect(Math.abs(small.width / small.height - 320 / 568) < 0.01).toBe(true)
  expect(shrink({ width: 480, height: 300, rgb: new Uint8Array(480 * 300 * 3) }, 1).width).toBe(480)
})
