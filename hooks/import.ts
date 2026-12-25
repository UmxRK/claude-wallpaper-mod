import type { EngineInterface } from 'claude-code'

import type { ImportedWallpaper } from '../types'
import { artFolder, ownFile, readBytes } from './art'
import { MAX_FRAMES, decode, sniff } from './engine/decode'
import type { Source } from './engine/render'

const FFMPEG = ['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']
const MAX_FILE = 2 * 1024 * 1024 * 1024
/** Files up to this size are decoded here when no helper program is found. */
const MAX_DIRECT = 32 * 1024 * 1024
const PROMPT = 'Choose an image, GIF or video'

type Platform = 'macos' | 'windows' | 'wsl' | 'linux' | 'unknown'

async function platformOf($: EngineInterface): Promise<Platform> {
  return (await $.session.info()).platform ?? 'unknown'
}


async function run($: EngineInterface, argv: string[], timeoutMs = 60_000, env?: Record<string, string>) {
  return $.process.run(argv, { timeoutMs, ...(env ? { env } : {}) }).catch(() => undefined)
}

/** Opens the system's own file dialog. `undefined`: the person closed it. */
export async function chooseFile($: EngineInterface): Promise<string | undefined> {
  const platform = await platformOf($)
  const wait = 10 * 60_000
  const attempts: string[][] =
    platform === 'macos'
      ? [['osascript', '-e', `POSIX path of (choose file with prompt "${PROMPT}" of type {"public.image", "public.movie"})`]]
      : platform === 'windows'
        ? [['powershell', '-NoProfile', '-STA', '-Command',
            `[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Windows.Forms;$d=New-Object Windows.Forms.OpenFileDialog;$d.Title='${PROMPT}';$d.Filter='Pictures and videos|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp;*.tif;*.tiff;*.avif;*.heic;*.mp4;*.mov;*.m4v;*.webm;*.mkv;*.avi|All files|*.*';$o=New-Object Windows.Forms.Form -Property @{TopMost=$true};if($d.ShowDialog($o) -eq 'OK'){$d.FileName}`]]
        : [
            ['zenity', '--file-selection', `--title=${PROMPT}`],
            ['kdialog', '--title', PROMPT, '--getopenfilename', '.'],
          ]
  for (const argv of attempts) {
    const answer = await run($, argv, wait)
    if (answer === undefined) continue
    const path = answer.stdout.replace(/[\r\n]+$/, '')
    if (path !== '') return path
    // A closed dialog exits 1 with nothing to say but "canceled"; anything else is a dialog that never opened.
    if (!/display|execution error(?!.*-128)/i.test(answer.stderr)) return undefined
  }
  throw new Error('No file dialog is available where this session runs. Type or paste the path of the file instead.')
}

/** Accepts what people paste: quotes, `file://` addresses, escaped spaces and `~`. */
export function cleanPath(text: string, home: string | undefined, platform: Platform): string {
  let path = text.trim().replace(/^(['"])(.*)\1$/, '$2')
  if (path.startsWith('file://')) {
    path = decodeURIComponent(path.slice(7))
    if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1)
  } else if (platform !== 'windows') path = path.replace(/\\(.)/g, '$1')
  if (home && (path === '~' || path.startsWith('~/') || path.startsWith('~\\'))) path = home + path.slice(1)
  return path
}

async function findFfmpeg($: EngineInterface): Promise<string | undefined> {
  for (const name of FFMPEG) if ((await run($, [name, '-version'], 10_000))?.exitCode === 0) return name
  return undefined
}

/** Seconds of video or animation in a file, 0 for a still picture. */
async function durationOf($: EngineInterface, ffmpeg: string, path: string): Promise<number> {
  const said = (await run($, [ffmpeg, '-hide_banner', '-nostdin', '-i', `file:${path}`], 30_000))?.stderr ?? ''
  const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(said) ?? []
  const isStill = /Input #0, (image2|\w+_pipe)/.test(said) && !/Input #0, gif/.test(said)
  return h === undefined || isStill ? 0 : Number(h) * 3600 + Number(m) * 60 + Number(s)
}

async function withFfmpeg($: EngineInterface, ffmpeg: string, path: string, clipSeconds: number, out: string): Promise<Source> {
  const seconds = Math.min(await durationOf($, ffmpeg, path), clipSeconds)
  const isMoving = seconds > 0.15
  const width = isMoving ? 320 : 480
  const filters = [
    ...(isMoving ? [`fps=${(MAX_FRAMES / seconds).toFixed(4)}`] : []),
    `scale='min(${width},iw)':-2:flags=area`,
  ].join(',')
  const done = await run($, [
    ffmpeg, '-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file,pipe',
    ...(isMoving ? ['-t', String(seconds)] : []),
    '-i', `file:${path}`, '-an', '-sn', '-vf', filters,
    '-frames:v', String(isMoving ? MAX_FRAMES : 1), '-f', 'image2pipe', '-c:v', 'ppm', `file:${out}`,
  ], 180_000)
  if (done?.exitCode !== 0) {
    throw new Error('This file could not be read as a picture or video. It may be damaged, or not be one.')
  }
  const source = decode(await readBytes($, out))
  return { ...source, durationMs: source.frames.length > 1 ? Math.round(seconds * 1000) : 0 }
}

/** Stills only: the converter each system already has, for when ffmpeg is missing. */
async function withSystemTool($: EngineInterface, path: string, out: string): Promise<Source | undefined> {
  const platform = await platformOf($)
  // The path goes to PowerShell as a variable, never as part of the script.
  const attempts: { argv: string[]; env?: Record<string, string> }[] =
    platform === 'macos'
      ? [{ argv: ['sips', '-s', 'format', 'png', '-Z', '960', path, '--out', out] }]
      : platform === 'windows'
        ? [{
            argv: ['powershell', '-NoProfile', '-Command', `Add-Type -AssemblyName System.Drawing;$i=[Drawing.Image]::FromFile($env:WALLPAPER_IN);$w=[Math]::Min(960,$i.Width);$h=[Math]::Max(1,[int]($i.Height*$w/$i.Width));$b=New-Object Drawing.Bitmap $w,$h;$g=[Drawing.Graphics]::FromImage($b);$g.InterpolationMode='HighQualityBicubic';$g.DrawImage($i,0,0,$w,$h);$b.Save($env:WALLPAPER_OUT,[Drawing.Imaging.ImageFormat]::Png)`],
            env: { WALLPAPER_IN: path, WALLPAPER_OUT: out },
          }]
        : ['magick', 'convert'].map(tool => ({ argv: [tool, `${path}[0]`, '-resize', '960x960>', '-interlace', 'none', `png:${out}`] }))
  for (const { argv, env } of attempts) {
    if ((await run($, argv, 60_000, env))?.exitCode === 0) return decode(await readBytes($, out))
  }
  return undefined
}

async function convert($: EngineInterface, path: string, size: number, clipSeconds: number, out: string): Promise<Source> {
  const { base64 } = await $.fs.read(path, { as: 'bytes', length: 64 })
  const kind = sniff(Uint8Array.fromBase64(base64))
  // A small PNG is read here first: ffmpeg would drop its transparency.
  if (kind === 'png' && size < 4 * 1024 * 1024) {
    const direct = await readBytes($, path).then(decode).catch(() => undefined)
    if (direct) return direct
  }
  const ffmpeg = await findFfmpeg($)
  if (ffmpeg) return withFfmpeg($, ffmpeg, path, clipSeconds, out)
  if (kind === 'gif' && size < MAX_DIRECT) return decode(await readBytes($, path))
  const still = await withSystemTool($, path, out)
  if (still) return still
  if (kind === 'png' && size < MAX_DIRECT) return decode(await readBytes($, path))
  throw new Error('Videos and this kind of picture need ffmpeg. Install it (macOS: brew install ffmpeg, Windows: winget install ffmpeg, Linux: apt install ffmpeg), then try again.')
}

const titleOf = (fileName: string) => {
  const words = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return words === '' ? 'My wallpaper' : (words[0]!.toUpperCase() + words.slice(1)).slice(0, 60)
}

/** Converts a file and keeps the result, so the original can move or go. */
export async function importFile($: EngineInterface, text: string, clipSeconds: number): Promise<ImportedWallpaper> {
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  const path = cleanPath(text, home, await platformOf($))
  if (path === '') throw new Error('Enter the path of an image, GIF or video.')
  const stat = await $.fs.stat(path).catch(() => undefined)
  if (stat === undefined) throw new Error(`There is no file at ${path} on the machine this session runs on.`)
  if (stat.kind !== 'file') throw new Error('That is a folder. Choose an image, GIF or video.')
  if (stat.size === 0) throw new Error('That file is empty.')
  if (stat.size > MAX_FILE) throw new Error('That file is over 2 GB. Trim it first.')

  const addedAt = await $.clock.now()
  const id = `own-${addedAt.toString(36)}`
  const folder = await artFolder($)
  await $.fs.write(`${folder}/.keep`, '') // makes the folder, which ffmpeg will not
  const scratch = `${folder}/${id}.tmp`
  const copy = `${folder}/${id}.src`
  // ffmpeg and ImageMagick read these characters as patterns, so such a file is read under another name.
  const isPattern = /[%[\]*?]/.test(path)
  try {
    if (isPattern) await $.fs.copy(path, copy)
    const source = await convert($, isPattern ? copy : path, stat.size, clipSeconds, scratch)
    const size = source.width * source.height * 3
    const all = new Uint8Array(size * source.frames.length)
    source.frames.forEach((frame, i) => all.set(frame, i * size))
    await $.fs.write(await ownFile($, id), { base64: all.toBase64() })
    const fileName = path.split(/[\\/]/).at(-1) ?? path
    return {
      id,
      title: titleOf(fileName),
      fileName,
      width: source.width,
      height: source.height,
      frames: source.frames.length,
      durationMs: source.durationMs,
      addedAt,
    }
  } finally {
    await $.fs.remove(scratch).catch(() => undefined)
    if (isPattern) await $.fs.remove(copy).catch(() => undefined)
  }
}
