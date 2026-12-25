import type { WallpaperSettings } from '../settings'

/** Decoded pixels: tightly packed RGB frames of one size. */
export type Source = { width: number; height: number; frames: Uint8Array[]; durationMs: number }
export type Scheme = 'dark' | 'light'
export type RenderOptions = {
  settings: WallpaperSettings
  /** Most columns to draw; the length budget may lower it. */
  columns: number
  /** Most characters of SVG to answer. */
  budget: number
  schemes: readonly Scheme[]
  /** Fade the art in, for a wallpaper that has just been applied. */
  isRevealed?: boolean
  isStill?: boolean
}

// One character cell is 10 by 17 units, so x and y stay short integers.
const CELL_W = 10
const CELL_H = 17
const ASPECT = 16 / 10
const FONT = `Menlo,'Lucida Console','DejaVu Sans Mono',monospace` // every face here advances 0.6em

/** Lightest mark first. `strokes` lets contours be drawn with directional marks. */
export const GLYPHS: Record<string, { ramp: string; strokes: boolean }> = {
  atmosphere: { ramp: '·.:~+*o', strokes: true },
  dots: { ramp: '··•●', strokes: false },
  lines: { ramp: '·-~=≡', strokes: true },
  classic: { ramp: '.,:;ilcoO', strokes: true },
  blocks: { ramp: '░░▒▓', strokes: false },
  binary: { ramp: '10', strokes: false },
}

type Rgb = [number, number, number]
type Grid = { cols: number; rows: number; color: Float32Array; luma: Float32Array }

const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v)
const lumaOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b

const hash = (x: number, y: number) => {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** Ordered enough to spread marks evenly, loose enough to show no pattern. */
const noise = (x: number, y: number) => {
  const ign = (52.9829189 * ((0.06711056 * x + 0.00583715 * y * 2) % 1)) % 1
  return 0.6 * ign + 0.4 * hash(x, y)
}

/** Area-averages one frame, cropped by scale and position, into character cells. */
function sample(source: Source, frame: Uint8Array, cols: number, rows: number, s: WallpaperSettings): Grid {
  const { width: w, height: h } = source
  const zoom = 100 / s.scale
  const cropW = Math.min(w, h * ASPECT) * zoom
  const cropH = Math.min(h, w / ASPECT) * zoom
  const left = ((w - cropW) * s.positionX) / 100
  const top = ((h - cropH) * s.positionY) / 100
  const color = new Float32Array(cols * rows * 3)
  const luma = new Float32Array(cols * rows)

  for (let r = 0; r < rows; r++) {
    const y0 = Math.min(h - 1, Math.floor(top + (r * cropH) / rows))
    const y1 = Math.min(h, Math.max(y0 + 1, Math.floor(top + ((r + 1) * cropH) / rows)))
    for (let c = 0; c < cols; c++) {
      const x0 = Math.min(w - 1, Math.floor(left + (c * cropW) / cols))
      const x1 = Math.min(w, Math.max(x0 + 1, Math.floor(left + ((c + 1) * cropW) / cols)))
      let R = 0
      let G = 0
      let B = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0, i = (y * w + x0) * 3; x < x1; x++, i += 3) {
          R += frame[i]!
          G += frame[i + 1]!
          B += frame[i + 2]!
        }
      }
      const n = (y1 - y0) * (x1 - x0) * 255
      const at = r * cols + c
      color[at * 3] = R / n
      color[at * 3 + 1] = G / n
      color[at * 3 + 2] = B / n
      // A vivid red or blue is bright to the eye, whatever its grey says.
      luma[at] = 0.62 * lumaOf(R / n, G / n, B / n) + (0.38 * Math.max(R, G, B)) / n
    }
  }
  return { cols, rows, color, luma }
}

/** The value below which `share` of the sorted samples lie. */
const quantile = (sorted: Float32Array, share: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0

function boxBlur(src: Float32Array, cols: number, rows: number, rx: number, ry: number): Float32Array {
  const mid = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0
      for (let k = -rx; k <= rx; k++) sum += src[r * cols + clamp(c + k, 0, cols - 1)]!
      mid[r * cols + c] = sum / (2 * rx + 1)
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0
      for (let k = -ry; k <= ry; k++) sum += mid[clamp(r + k, 0, rows - 1) * cols + c]!
      out[r * cols + c] = sum / (2 * ry + 1)
    }
  }
  return out
}

/** Splits the colours into at most `count` averages, widest box first. */
function medianCut(colors: Rgb[], count: number): Rgb[] {
  if (colors.length === 0) return []
  const boxes = [colors]
  while (boxes.length < count) {
    let best = -1
    let bestScore = 0
    let axis = 0
    boxes.forEach((box, i) => {
      if (box.length < 2) return
      for (let a = 0; a < 3; a++) {
        let lo = 1
        let hi = 0
        for (const color of box) {
          lo = Math.min(lo, color[a]!)
          hi = Math.max(hi, color[a]!)
        }
        const score = (hi - lo) * Math.sqrt(box.length)
        if (hi - lo > 0.02 && score > bestScore) {
          best = i
          bestScore = score
          axis = a
        }
      }
    })
    if (best < 0) break
    const box = boxes[best]!.sort((a, b) => a[axis]! - b[axis]!)
    const half = box.length >> 1
    boxes.splice(best, 1, box.slice(0, half), box.slice(half))
  }
  return boxes.map(box => {
    const sum: Rgb = [0, 0, 0]
    for (const color of box) for (let a = 0; a < 3; a++) sum[a]! += color[a]!
    return sum.map(v => v / box.length) as Rgb
  })
}

const hex = (color: Rgb) =>
  `#${color.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('')}`
export const parseHex = (value: string): Rgb => {
  const n = Number.parseInt(value.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Gives a colour the wanted lightness, keeping its hue. */
function withLuma(color: Rgb, target: number): Rgb {
  const l = lumaOf(...color)
  if (l < 0.004) return [target, target, target]
  const scaled = color.map(v => (v * target) / l) as Rgb
  const top = Math.max(...scaled)
  if (top <= 1) return scaled
  // Past the gamut: blend toward white just enough to hold the lightness.
  const clipped = scaled.map(v => v / top) as Rgb
  const at = lumaOf(...clipped)
  return mix(clipped, [1, 1, 1], clamp((target - at) / (1 - at + 1e-6)))
}

function tint(color: Rgb, s: WallpaperSettings, l: number): Rgb {
  if (s.colorMode === 'mono') return parseHex(s.colorA)
  if (s.colorMode === 'duotone') return mix(parseHex(s.colorA), parseHex(s.colorB), clamp(l))
  const grey = lumaOf(...color)
  return mix([grey, grey, grey], color, s.saturation / 100).map(v => clamp(v)) as Rgb
}

type Mark = { glyph: string; color: Rgb; weight: number } | null

/** Decides, for every cell of one frame, whether a mark goes there and which. */
function mark(grid: Grid, levels: [number, number], scheme: Scheme, s: WallpaperSettings): Mark[] {
  const { cols, rows, color } = grid
  const set = s.glyphs === 'custom' && s.customGlyphs.trim() !== ''
    ? { ramp: s.customGlyphs, strokes: false }
    : (GLYPHS[s.glyphs] ?? GLYPHS.atmosphere!)
  const ramp = [...set.ramp].filter(char => char.trim() !== '')
  const detail = s.detail / 100

  const span = Math.max(0.05, levels[1] - levels[0])
  const tone = grid.luma.map(l => clamp((clamp((l - levels[0]) / span) - 0.5) * (s.contrast / 100) + 0.5 + (s.brightness - 100) / 200))
  const around = boxBlur(tone, cols, rows, 4, 2)
  const soft = boxBlur(tone, cols, rows, 1, 0)

  const ink = new Float32Array(cols * rows)
  const edge = new Float32Array(cols * rows)
  const angle = new Float32Array(cols * rows)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const at = r * cols + c
      const l = clamp(tone[at]! + detail * 1.2 * (tone[at]! - around[at]!))
      const gx = soft[r * cols + Math.min(cols - 1, c + 1)]! - soft[r * cols + Math.max(0, c - 1)]!
      const gy = (soft[Math.min(rows - 1, r + 1) * cols + c]! - soft[Math.max(0, r - 1) * cols + c]!) / 2
      edge[at] = Math.hypot(gx, gy)
      angle[at] = Math.atan2(gy, gx)
      const lit = scheme === 'dark' ? l : 1 - l
      // Flat areas thin out, so skies and walls become space and form keeps its weight.
      ink[at] = lit * (0.62 + 0.38 * clamp(edge[at]! * 7)) + 0.35 * detail * clamp(edge[at]! * 3)
    }
  }

  const coverage = 0.06 + 0.68 * (s.density / 100)
  const cut = quantile(Float32Array.from(ink).sort(), 1 - coverage)
  const top = quantile(Float32Array.from(ink).sort(), 0.995)
  const range = Math.max(0.04, top - cut)
  const strokeCut = Math.max(0.05, quantile(Float32Array.from(edge).sort(), 1 - 0.3 * detail))

  return Array.from({ length: cols * rows }, (_, at) => {
    const c = at % cols
    const r = (at - c) / cols
    const spread = (noise(c, r) - 0.5) * 0.9
    const t = (ink[at]! - cut) / range + spread * (0.35 + 0.25 * (1 - detail))
    if (ink[at]! < 0.05 || t <= 0) return null

    const weight = clamp(t)
    let glyph = ramp[Math.min(ramp.length - 1, Math.floor(weight ** 1.15 * ramp.length))]!
    if (s.glyphs === 'binary') glyph = hash(c, r) > 0.5 ? '1' : '0'
    if (set.strokes && detail > 0 && edge[at]! > strokeCut) {
      // The mark runs along the contour: across the gradient, in quarter turns.
      const turn = Math.round((((angle[at]! + Math.PI) % Math.PI) / Math.PI) * 4) % 4
      glyph = '|/-\\'[turn]!
    }
    const l = tone[at]!
    const base = tint([color[at * 3]!, color[at * 3 + 1]!, color[at * 3 + 2]!], s, l)
    const lightness = scheme === 'dark' ? 0.4 + 0.52 * weight : 0.56 - 0.42 * weight
    return { glyph, color: withLuma(base, lightness), weight }
  })
}

const escapeXml = (text: string) => text.replace(/[&<>]/g, char => (char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;'))

/** Neighbours that could spell a comment, `url(`, `data:` or `@import`, any of which the apps refuse in a scene. */
const UNSAFE_PAIR = /\/\*|[a-z][(:]|@[a-z]/i

type Cell = { glyph: string; ink: number } | null

/** Writes cells as rows of text, a new span only where the colour changes. */
function writeRows(cells: Cell[], cols: number, rows: number): string {
  let out = ''
  for (let r = 0; r < rows; r++) {
    let line = ''
    let run = ''
    let start = 0
    let ink = -1
    let gap = 0
    const flush = () => {
      if (run !== '') line += `<tspan x="${start * CELL_W}" class="${String.fromCharCode(97 + ink)}">${escapeXml(run)}</tspan>`
      run = ''
    }
    for (let c = 0; c < cols; c++) {
      const cell = cells[r * cols + c]
      if (cell == null) {
        gap++
        continue
      }
      if (run !== '' && cell.ink === ink && gap <= 12 && run.length < 60 && !(gap === 0 && UNSAFE_PAIR.test(run.at(-1)! + cell.glyph))) {
        run += ' '.repeat(gap) + cell.glyph
      } else {
        flush()
        run = cell.glyph
        start = c
        ink = cell.ink
      }
      gap = 0
    }
    flush()
    if (line !== '') out += `<text y="${r * CELL_H + 13}">${line}</text>`
  }
  return out
}

/**
 * The picture's soft colour field. Each strip is a sideways gradient that ramps
 * in over the one above, which blends a small grid smoothly with no blur filter.
 */
function wash(source: Source, scheme: Scheme, s: WallpaperSettings, ground: Rgb, width: number, height: number): string {
  if (s.glow === 0) return ''
  const cols = 15
  const rows = 10
  const grid = sample(source, source.frames[0]!, cols, rows, s)
  const name = `${scheme[0]}w`
  const step = height / (rows - 1)
  let defs = `<linearGradient id="${name}r" x2="0" y2="1"><stop stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><mask id="${name}m" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#${name}r)"/></mask>`
  let strips = ''
  for (let r = 0; r < rows; r++) {
    let stops = ''
    for (let c = 0; c < cols; c++) {
      const at = r * cols + c
      const l = grid.luma[at]!
      const base = tint([grid.color[at * 3]!, grid.color[at * 3 + 1]!, grid.color[at * 3 + 2]!], s, l)
      // On a light page full-strength colour reads as candy, so it is muted there.
      const color = scheme === 'dark' ? mix(ground, withLuma(base, 0.03 + 0.55 * l), 0.92) : mix(ground, withLuma(base, 0.6 + 0.36 * l), 0.5)
      stops += `<stop offset="${(c / (cols - 1)).toFixed(2)}" stop-color="${hex(color)}"/>`
    }
    defs += `<linearGradient id="${name}${r}">${stops}</linearGradient>`
    const y = Math.round((r - 1) * step)
    strips += r === 0
      ? `<rect width="${width}" height="${height}" fill="url(#${name}0)"/>`
      : `<rect y="${y}" width="${width}" height="${Math.ceil(step) + 1}" fill="url(#${name}${r})" mask="url(#${name}m)"/><rect y="${Math.round(y + step)}" width="${width}" height="${Math.max(0, Math.ceil(height - y - step))}" fill="url(#${name}${r})"/>`
  }
  return `<defs>${defs}</defs><g opacity="${s.glow / 100}">${strips}</g>`
}

function drawScheme(source: Source, scheme: Scheme, cols: number, rows: number, inks: number, o: RenderOptions) {
  const s = o.settings
  const isPlaying = !o.isStill && s.motion === 'play' && source.frames.length > 1
  const frames = isPlaying ? source.frames : source.frames.slice(0, 1)
  const grids = frames.map(frame => sample(source, frame, cols, rows, s))
  const allLuma = Float32Array.from(grids.flatMap(grid => [...grid.luma])).sort()
  const levels: [number, number] = [quantile(allLuma, 0.02), quantile(allLuma, 0.98)]
  const marks = grids.map(grid => mark(grid, levels, scheme, s))

  const drawn = marks.flatMap(frame => frame.filter(one => one !== null).map(one => [...one.color] as Rgb))
  const palette = medianCut(drawn, inks)
  const far = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
  const cells = marks.map(frame => {
    let last = -1
    return frame.map((one, at): Cell => {
      if (at % cols === 0) last = -1
      if (one === null) return null
      let ink = 0
      for (let i = 1; i < palette.length; i++) if (far(one.color, palette[i]!) < far(one.color, palette[ink]!)) ink = i
      // Stay with the neighbour's colour when it is nearly as close: fewer spans, calmer rows.
      if (last >= 0 && far(one.color, palette[last]!) < far(one.color, palette[ink]!) * 1.6 + 0.006) ink = last
      last = ink
      return { glyph: one.glyph, ink }
    })
  })

  const average = medianCut(drawn, 1)[0] ?? [0.5, 0.5, 0.5]
  const ground = mix(scheme === 'dark' ? [0.055, 0.06, 0.075] : [0.965, 0.96, 0.95], withLuma(average, scheme === 'dark' ? 0.07 : 0.93), 0.5)

  let art = ''
  if (isPlaying) {
    const same = cells[0]!.map((cell, at) => cells.every(frame => frame[at]?.glyph === cell?.glyph && frame[at]?.ink === cell?.ink))
    art = writeRows(cells[0]!.map((cell, at) => (same[at] ? cell : null)), cols, rows)
    cells.forEach((frame, i) => {
      art += `<g class="f f${i}">${writeRows(frame.map((cell, at) => (same[at] ? null : cell)), cols, rows)}</g>`
    })
  } else if (!o.isStill && s.motion === 'shimmer') {
    // A few bright marks breathe in three groups; the rest never repaints.
    const group = (at: number) => {
      const one = marks[0]![at]
      const h = hash(at, 7)
      return one != null && one.weight > 0.35 && h < 0.09 ? 1 + Math.floor((h / 0.09) * 3) : 0
    }
    for (let g = 0; g < 4; g++) {
      const layer = writeRows(cells[0]!.map((cell, at) => (group(at) === g ? cell : null)), cols, rows)
      art += g === 0 ? layer : `<g class="s s${g}">${layer}</g>`
    }
  } else {
    art = writeRows(cells[0]!, cols, rows)
  }

  const width = cols * CELL_W
  const height = rows * CELL_H
  const calm = s.calm / 100
  const veil = calm === 0 ? '' : `<defs><linearGradient id="${scheme}v">${[0, 0.28, 0.72, 1]
    .map((at, i) => `<stop offset="${at}" stop-color="${hex(ground)}" stop-opacity="${i === 0 || i === 3 ? 0 : calm}"/>`)
    .join('')}</linearGradient></defs><rect width="${width}" height="${height}" fill="url(#${scheme}v)"/>`

  const scope = scheme === 'dark' ? 'D' : 'L'
  return {
    css: palette.map((color, i) => `.${scope} .${String.fromCharCode(97 + i)}{fill:${hex(color)}}`).join(''),
    body: `<g class="${scope}"><rect width="${width}" height="${height}" fill="${hex(ground)}"/><g opacity="${s.opacity / 100}">${wash(source, scheme, s, ground, width, height)}<g class="m">${art}</g></g>${veil}</g>`,
  }
}

function motionCss(source: Source, o: RenderOptions): string {
  if (o.isStill) return ''
  const s = o.settings
  const rate = 100 / s.speed
  let css = ''
  if (o.isRevealed) css += '@keyframes in{from{opacity:0}}svg>g{animation:in 1.4s cubic-bezier(.2,.7,.2,1)}'
  if (s.motion === 'shimmer') {
    // Ten steps to a cycle, and delays of whole steps: the groups all repaint together, about once a second.
    css += `@keyframes s{50%{opacity:.12}}.s{animation:s ${(9 * rate).toFixed(2)}s steps(5) infinite}.s2{animation-delay:-${(2.7 * rate).toFixed(2)}s}.s3{animation-delay:-${(5.4 * rate).toFixed(2)}s}`
  }
  if (s.motion === 'drift') {
    // Two steps a second, each a third of a pixel: it looks continuous and leaves the screen alone in between.
    css += `@keyframes d{from{transform:scale(1.045)}to{transform:translate(-2%,-1.2%) scale(1.045)}}.m{animation:d ${(48 * rate).toFixed(1)}s steps(96) infinite alternate}`
  }
  const count = source.frames.length
  if (s.motion === 'play' && count > 1) {
    const total = (source.durationMs / 1000) * rate
    css += `@keyframes f{0%{visibility:visible}${(100 / count).toFixed(3)}%{visibility:hidden}}.f{visibility:hidden;animation:f ${total.toFixed(2)}s steps(1) infinite}.f0{visibility:visible}`
    for (let i = 1; i < count; i++) css += `.f${i}{animation-delay:${(((i - count) * total) / count).toFixed(3)}s}`
  }
  return css
}

/** Draws a source as one self-contained SVG, thinning it until it fits the budget. */
export function renderSvg(original: Source, options: RenderOptions): string {
  let source = original
  let columns = options.columns
  let inks = 14
  for (;;) {
    const cols = Math.round(columns)
    const rows = Math.round((cols * CELL_W) / ASPECT / CELL_H)
    const parts = options.schemes.map(scheme => drawScheme(source, scheme, cols, rows, inks, options))
    const both = options.schemes.length > 1
      ? '.L{display:none}@media(prefers-color-scheme:light){.L{display:inline}.D{display:none}}'
      : ''
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cols * CELL_W} ${rows * CELL_H}" preserveAspectRatio="xMidYMid slice"><style>text{font:16.6px ${FONT};white-space:pre}${both}${parts.map(p => p.css).join('')}${motionCss(source, options)}</style>${parts.map(p => p.body).join('')}</svg>`
    if (svg.length <= options.budget || cols <= 24) return svg
    // A busy clip keeps a readable grid by giving up frames first.
    if (options.settings.motion === 'play' && !options.isStill && source.frames.length > 6 && cols * Math.sqrt(options.budget / svg.length) < 80) {
      source = { ...source, frames: source.frames.filter((_, i) => i % 2 === 0) }
      continue
    }
    // Length grows with area: step straight to the size that should fit.
    columns = Math.max(24, cols * Math.min(0.95, Math.sqrt(options.budget / svg.length)))
    inks = Math.max(6, inks - 2)
  }
}
