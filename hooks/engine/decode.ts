/** Small decoders for the formats a mod can meet with no helper program: PNG, GIF and PPM. */
import type { Source } from './render'

export const MAX_FRAMES = 16
const STORED_WIDTH = 480
/** Past this many pixels a plain-JavaScript decode would stall the session. */
const MAX_PIXELS = 24_000_000

type Bitmap = { width: number; height: number; rgb: Uint8Array }

function checkSize(width: number, height: number) {
  if (!(width > 0 && height > 0)) throw new Error('The picture has no size.')
  if (width * height > MAX_PIXELS) throw new Error('The picture is too large to read without ffmpeg.')
}

/** RFC 1951/1950 inflate. */
export function inflate(data: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size)
  let at = 2
  let bits = 0
  let held = 0
  let end = 0
  const take = (n: number) => {
    while (held < n) {
      if (at >= data.length) throw new Error('The file is cut short.')
      bits |= data[at++]! << held
      held += 8
    }
    const value = bits & ((1 << n) - 1)
    bits >>>= n
    held -= n
    return value
  }
  const table = (lengths: number[]) => {
    const counts = new Uint16Array(16)
    for (const length of lengths) counts[length]!++
    counts[0] = 0
    const offsets = new Uint16Array(16)
    for (let i = 1; i < 16; i++) offsets[i] = offsets[i - 1]! + counts[i - 1]!
    const symbols = new Uint16Array(lengths.length)
    lengths.forEach((length, symbol) => {
      if (length) symbols[offsets[length]!++] = symbol
    })
    return { counts, symbols }
  }
  const read = ({ counts, symbols }: ReturnType<typeof table>) => {
    let code = 0
    let first = 0
    let index = 0
    for (let length = 1; length < 16; length++) {
      code |= take(1)
      const count = counts[length]!
      if (code - count < first) return symbols[index + (code - first)]!
      index += count
      first = (first + count) << 1
      code <<= 1
    }
    throw new Error('The file is damaged.')
  }
  const LENGTH = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
  const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
  const DISTANCE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

  for (let isLast = false; !isLast && end < size; ) {
    isLast = take(1) === 1
    const type = take(2)
    if (type === 0) {
      bits = 0
      held = 0
      const length = data[at]! | (data[at + 1]! << 8)
      at += 4
      const chunk = data.subarray(at, at + Math.min(length, size - end))
      out.set(chunk, end)
      end += chunk.length
      at += length
      continue
    }
    if (type === 3) throw new Error('The file is damaged.')
    let literals: ReturnType<typeof table>
    let distances: ReturnType<typeof table>
    if (type === 1) {
      literals = table(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)))
      distances = table(Array(30).fill(5))
    } else {
      const nLiterals = take(5) + 257
      const nDistances = take(5) + 1
      const nCodes = take(4) + 4
      const codes = Array(19).fill(0)
      for (let i = 0; i < nCodes; i++) codes[ORDER[i]!] = take(3)
      const reader = table(codes)
      const lengths: number[] = []
      while (lengths.length < nLiterals + nDistances) {
        const symbol = read(reader)
        if (symbol < 16) lengths.push(symbol)
        else {
          const value = symbol === 16 ? (lengths.at(-1) ?? 0) : 0
          const times = symbol === 16 ? 3 + take(2) : symbol === 17 ? 3 + take(3) : 11 + take(7)
          for (let i = 0; i < times; i++) lengths.push(value)
        }
      }
      literals = table(lengths.slice(0, nLiterals))
      distances = table(lengths.slice(nLiterals, nLiterals + nDistances))
    }
    while (end < size) {
      const symbol = read(literals)
      if (symbol === 256) break
      if (symbol < 256) {
        out[end++] = symbol
        continue
      }
      const length = LENGTH[symbol - 257]! + take(LENGTH_BITS[symbol - 257]!)
      const code = read(distances)
      const distance = DISTANCE[code]! + take(Math.max(0, (code >> 1) - 1))
      if (distance > end) throw new Error('The file is damaged.')
      for (let i = 0; i < length && end < size; i++, end++) out[end] = out[end - distance]!
    }
  }
  return out
}

export function decodePng(file: Uint8Array): Bitmap {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  let width = 0
  let height = 0
  let depth = 8
  let type = 2
  let palette = new Uint8Array()
  let alphas = new Uint8Array()
  const parts: Uint8Array[] = []
  for (let at = 8; at + 12 <= file.length; ) {
    const length = view.getUint32(at)
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8))
    const body = file.subarray(at + 8, at + 8 + length)
    if (name === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      depth = body[8]!
      type = body[9]!
      if (body[12] !== 0) throw new Error('Interlaced PNG files need ffmpeg. Save the picture again without interlacing.')
    } else if (name === 'PLTE') palette = body.slice()
    else if (name === 'tRNS') alphas = body.slice()
    else if (name === 'IDAT') parts.push(body)
    else if (name === 'IEND') break
    at += length + 12
  }
  checkSize(width, height)
  const packed = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  parts.reduce((at, part) => (packed.set(part, at), at + part.length), 0)

  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type]
  if (channels === undefined) throw new Error('This PNG uses an unknown colour type.')
  const stride = Math.ceil((width * channels * depth) / 8)
  const step = Math.max(1, (channels * depth) >> 3)
  const raw = inflate(packed, (stride + 1) * height)
  const rgb = new Uint8Array(width * height * 3)
  let before: Uint8Array = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1)
    const filter = raw[start]
    const line = raw.subarray(start + 1, start + 1 + stride)
    for (let i = 0; i < stride; i++) {
      const a = i >= step ? line[i - step]! : 0
      const b = before[i]!
      const c = i >= step ? before[i - step]! : 0
      if (filter === 1) line[i]! += a
      else if (filter === 2) line[i]! += b
      else if (filter === 3) line[i]! += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        line[i]! += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
    }
    before = line
    const value = (x: number, channel: number) => {
      const i = x * channels + channel
      if (depth === 8) return line[i]!
      if (depth === 16) return line[i * 2]!
      const shift = 8 - depth - ((i * depth) & 7)
      const small = (line[(i * depth) >> 3]! >> shift) & ((1 << depth) - 1)
      return type === 3 ? small : (small * 255) / ((1 << depth) - 1)
    }
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 3
      let alpha = 255
      if (type === 3) {
        const index = value(x, 0)
        rgb.set(palette.subarray(index * 3, index * 3 + 3), to)
        alpha = alphas[index] ?? 255
      } else {
        const isGrey = channels < 3
        for (let k = 0; k < 3; k++) rgb[to + k] = value(x, isGrey ? 0 : k)
        if (channels === 2 || channels === 4) alpha = value(x, channels - 1)
      }
      // Clear parts become black: space in the dark theme, and nothing the art would draw.
      if (alpha < 255) for (let k = 0; k < 3; k++) rgb[to + k] = (rgb[to + k]! * alpha) / 255
    }
  }
  return { width, height, rgb }
}

/** Keeps at most MAX_FRAMES, evenly spread over the whole animation. */
export const spread = (count: number) => {
  const kept = Math.min(count, MAX_FRAMES)
  return Array.from({ length: kept }, (_, i) => Math.floor((i * count) / kept))
}

export function decodeGif(file: Uint8Array): Source {
  const u16 = (at: number) => file[at]! | (file[at + 1]! << 8)
  const width = u16(6)
  const height = u16(8)
  checkSize(width, height)
  const tableAt = (flags: number, at: number) => (flags & 0x80 ? file.subarray(at, at + 3 * (2 << (flags & 7))) : undefined)
  const common = tableAt(file[10]!, 13)

  // First pass: where each picture is, so that only the kept ones are copied out.
  type Picture = { at: number; delay: number; clear: number; disposal: number }
  const pictures: Picture[] = []
  let at = 13 + (common?.length ?? 0)
  let next = { delay: 100, clear: -1, disposal: 0 }
  const skipBlocks = () => {
    while (at < file.length && file[at] !== 0) at += file[at]! + 1
    at++
  }
  while (at < file.length && file[at] !== 0x3b) {
    if (file[at] === 0x21) {
      if (file[at + 1] === 0xf9) {
        const flags = file[at + 3]!
        next = { delay: Math.max(20, u16(at + 4) * 10 || 100), clear: flags & 1 ? file[at + 6]! : -1, disposal: (flags >> 2) & 7 }
      }
      at += 2
      skipBlocks()
    } else if (file[at] === 0x2c) {
      pictures.push({ at, ...next })
      next = { delay: 100, clear: -1, disposal: 0 }
      at += 10 + (tableAt(file[at + 9]!, at + 10)?.length ?? 0) + 1
      skipBlocks()
    } else break
  }
  if (pictures.length === 0) throw new Error('The GIF holds no picture.')

  // The canvas is shared, so every picture is drawn whether or not it is kept.
  if (width * height * pictures.length > MAX_PIXELS * 5) throw new Error('This GIF is too long to read without ffmpeg.')
  const kept = new Set(spread(pictures.length))
  const canvas = new Uint8Array(width * height * 3)
  const frames: Bitmap[] = []
  let durationMs = 0
  pictures.forEach((picture, index) => {
    durationMs += picture.delay
    const p = picture.at
    const [left, top, w, h, flags] = [u16(p + 1), u16(p + 3), u16(p + 5), u16(p + 7), file[p + 9]!]
    const local = tableAt(flags, p + 10)
    const colors = local ?? common ?? new Uint8Array(768)
    const saved = picture.disposal === 3 ? canvas.slice() : undefined
    const pixels = unpackLzw(file, p + 10 + (local?.length ?? 0), w * h)
    const rowOf = flags & 0x40 ? interlacedRows(h) : undefined
    for (let y = 0; y < h; y++) {
      const row = top + (rowOf ? rowOf[y]! : y)
      if (row >= height) continue
      for (let x = 0; x < w && left + x < width; x++) {
        const color = pixels[y * w + x]!
        if (color === picture.clear) continue
        const to = (row * width + left + x) * 3
        canvas[to] = colors[color * 3] ?? 0
        canvas[to + 1] = colors[color * 3 + 1] ?? 0
        canvas[to + 2] = colors[color * 3 + 2] ?? 0
      }
    }
    if (kept.has(index)) frames.push(shrink({ width, height, rgb: canvas }, kept.size))
    if (saved) canvas.set(saved)
    if (picture.disposal === 2) {
      for (let y = top; y < Math.min(height, top + h); y++) canvas.fill(0, (y * width + left) * 3, (y * width + Math.min(width, left + w)) * 3)
    }
  })
  return { width: frames[0]!.width, height: frames[0]!.height, frames: frames.map(frame => frame.rgb), durationMs }
}

const interlacedRows = (height: number) =>
  ([[0, 8], [4, 8], [2, 4], [1, 2]] as const).flatMap(([start, step]) =>
    Array.from({ length: Math.max(0, Math.ceil((height - start) / step)) }, (_, i) => start + i * step),
  )

function unpackLzw(file: Uint8Array, start: number, size: number): Uint8Array {
  const out = new Uint8Array(size)
  const least = file[start]!
  const clear = 1 << least
  const prefix = new Uint16Array(4096)
  const suffix = new Uint8Array(4096)
  const stack = new Uint8Array(4097)
  for (let i = 0; i < clear; i++) suffix[i] = i
  let at = start + 1
  let left = file[at++] ?? 0
  let bits = 0
  let held = 0
  let width = least + 1
  let free = clear + 2
  let old = -1
  let first = 0
  let end = 0
  while (end < size) {
    while (held < width) {
      if (left === 0) {
        left = file[at++] ?? 0
        if (left === 0) return out
      }
      bits |= (file[at++] ?? 0) << held
      held += 8
      left--
    }
    let code = bits & ((1 << width) - 1)
    bits >>>= width
    held -= width
    if (code === clear) {
      width = least + 1
      free = clear + 2
      old = -1
      continue
    }
    if (code === clear + 1) break
    if (code > free || (old < 0 && code >= clear)) throw new Error('The GIF is damaged.')
    const given = code
    let depth = 0
    if (code === free) {
      stack[depth++] = first
      code = old
    }
    while (code >= clear) {
      stack[depth++] = suffix[code]!
      code = prefix[code]!
    }
    first = code
    stack[depth++] = first
    if (old >= 0 && free < 4096) {
      prefix[free] = old
      suffix[free++] = first
      if (free === 1 << width && width < 12) width++
    }
    old = given
    while (depth > 0 && end < size) out[end++] = stack[--depth]!
  }
  return out
}

/** Reads one or more binary PPM pictures set end to end, which is what ffmpeg is asked for. */
export function decodePpm(file: Uint8Array): Bitmap[] {
  const frames: Bitmap[] = []
  let at = 0
  while (file[at] === 0x50 && file[at + 1] === 0x36) {
    at += 2
    const fields: number[] = []
    while (fields.length < 3) {
      while (file[at]! <= 32) at++
      let value = 0
      while (file[at]! > 32) value = value * 10 + file[at++]! - 48
      fields.push(value)
    }
    at++
    const [width, height] = fields as [number, number, number]
    checkSize(width, height)
    const size = width * height * 3
    if (at + size > file.length) break
    frames.push({ width, height, rgb: file.slice(at, at + size) })
    at += size
  }
  if (frames.length === 0) throw new Error('No picture could be read from this file.')
  return frames
}

/** The app writes at most 4 MiB a file; the rest is room for rounding. */
const MAX_STORED = 4_000_000

/** Averages a bitmap down to the size wallpapers are kept at, `count` of them to a file. */
export function shrink(source: Bitmap, count: number): Bitmap {
  const bytes = source.width * source.height * 3 * count
  const ratio = Math.max(1, source.width / STORED_WIDTH, source.height / (STORED_WIDTH * 2), Math.sqrt(bytes / MAX_STORED))
  const width = Math.max(1, Math.round(source.width / ratio))
  const height = Math.max(1, Math.round(source.height / ratio))
  if (ratio === 1) return { ...source, rgb: source.rgb.slice() }
  const rgb = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * ratio)
    const y1 = Math.min(source.height, Math.max(y0 + 1, Math.floor((y + 1) * ratio)))
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * ratio)
      const x1 = Math.min(source.width, Math.max(x0 + 1, Math.floor((x + 1) * ratio)))
      let r = 0
      let g = 0
      let b = 0
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0, i = (sy * source.width + x0) * 3; sx < x1; sx++, i += 3) {
          r += source.rgb[i]!
          g += source.rgb[i + 1]!
          b += source.rgb[i + 2]!
        }
      }
      const n = (y1 - y0) * (x1 - x0)
      const to = (y * width + x) * 3
      rgb[to] = r / n
      rgb[to + 1] = g / n
      rgb[to + 2] = b / n
    }
  }
  return { width, height, rgb }
}

const startsWith = (file: Uint8Array, text: string) => [...text].every((char, i) => file[i] === char.charCodeAt(0))

/** What a file really is, from its first bytes and never its name. */
export const sniff = (file: Uint8Array) =>
  startsWith(file, '\x89PNG') ? 'png' : startsWith(file, 'GIF8') ? 'gif' : startsWith(file, 'P6') ? 'ppm' : 'other'

export function decode(file: Uint8Array): Source {
  const kind = sniff(file)
  if (kind === 'gif') return decodeGif(file)
  if (kind === 'other') throw new Error('This format needs ffmpeg.')
  const bitmaps = kind === 'png' ? [decodePng(file)] : decodePpm(file)
  const small = bitmaps.map(one => shrink(one, bitmaps.length))
  return { width: small[0]!.width, height: small[0]!.height, frames: small.map(one => one.rgb), durationMs: 0 }
}
