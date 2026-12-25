#!/usr/bin/env node
// Turns library/catalogue.json into library/art/*.png and library/ATTRIBUTION.md.
// Needs Node 20+ and an ffmpeg with JPEG XL. Downloads are kept in library/.cache.
//   node tools/build-library.mjs            build what is missing
//   node tools/build-library.mjs <id> ...   build these again
import { execFile } from 'node:child_process'
import { access, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const folder = join(import.meta.dirname, '..', 'library')
const again = process.argv.slice(2)
const entries = JSON.parse(await readFile(join(folder, 'catalogue.json'), 'utf8'))
const exists = path => access(path).then(() => true, () => false)
const sleep = seconds => new Promise(done => setTimeout(done, seconds * 1000))

async function download(url, path) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const answer = await fetch(url, { headers: { 'user-agent': 'wallpaper-library-builder/1.0' } })
    if (answer.ok) return writeFile(path, Buffer.from(await answer.arrayBuffer()))
    if (answer.status !== 429 && answer.status !== 503) throw new Error(`HTTP ${answer.status}`)
    const wait = Number(answer.headers.get('retry-after')) || 30
    console.log(`  the site asks to wait ${wait} s`)
    await sleep(wait + 1)
  }
  throw new Error('still limited')
}

await mkdir(join(folder, 'art'), { recursive: true })
await mkdir(join(folder, '.cache'), { recursive: true })
let failures = 0
for (const { id, image, crop = [0, 0, 0, 0] } of entries) {
  const out = join(folder, 'art', `${id}.png`)
  if ((await exists(out)) && !again.includes(id)) continue
  const original = join(folder, '.cache', id)
  try {
    if (!(await exists(original))) await download(image, original)
    const [left, top, right, bottom] = crop
    // 480 pixels are more than the finest grid samples; 96 colours keep a picture near 60 KB.
    const filters =
      `crop=iw*${1 - left - right}:ih*${1 - top - bottom}:iw*${left}:ih*${top},scale=480:-2:flags=area,format=rgb24,` +
      `split[a][b];[a]palettegen=max_colors=96:reserve_transparent=0[p];[b][p]paletteuse=dither=none`
    await run('ffmpeg', ['-v', 'error', '-y', '-i', original, '-frames:v', '1', '-filter_complex', filters, out])
    console.log(`built ${id}`)
  } catch (error) {
    failures++
    console.error(`FAILED ${id}: ${error.message.slice(0, 300)}`)
  }
}

const ids = new Set(entries.map(one => `${one.id}.png`))
for (const file of await readdir(join(folder, 'art'))) if (!ids.has(file)) await rm(join(folder, 'art', file))

const link = (text, url) => `[${text.replace(/[[\]|]/g, '\\$&')}](${url})`
const rows = entries.map(one =>
  `| ${one.title} | ${one.artist.replace(/\|/g, '\\|')} | ${link(one.source, one.sourceUrl)} | ${link(one.license, one.licenseUrl)} |`)
await writeFile(join(folder, 'ATTRIBUTION.md'), `# Attribution

Each picture in \`art/\` was scaled down to 480 pixels wide, reduced to 96 colours and, for some, cropped at the edges.
It keeps the licence of its original, listed here; the mod's own licence covers the code alone.
This file is written by \`tools/build-library.mjs\` from \`catalogue.json\`.

| Title | Artist | Source | Licence |
| --- | --- | --- | --- |
${rows.join('\n')}
`)
console.log(`${entries.length} entries, ${failures} failed`)
process.exitCode = failures > 0 ? 1 : 0
