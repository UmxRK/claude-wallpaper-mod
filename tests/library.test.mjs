// node --test tests/library.test.mjs
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'

const library = new URL('../library/', import.meta.url)
const entries = JSON.parse(await readFile(new URL('catalogue.json', library), 'utf8'))

test('every entry is complete, credited and linked', () => {
  assert.equal(new Set(entries.map(one => one.id)).size, entries.length)
  for (const one of entries) {
    assert.match(one.id, /^[a-z0-9-]+$/, one.id) // it names a file and part of a slider's key
    assert.ok(!one.id.startsWith('own-'), `${one.id}: own- is for imported wallpapers`)
    for (const key of ['title', 'artist', 'category', 'license', 'source']) assert.ok(one[key]?.trim(), `${one.id}: ${key}`)
    for (const key of ['licenseUrl', 'sourceUrl', 'image']) assert.equal(new URL(one[key]).protocol, 'https:', `${one.id}: ${key}`)
    assert.ok(!/\b(NC|ND)\b/.test(one.license), `${one.id}: its licence forbids this use`)
    assert.ok(Array.isArray(one.tags) && one.tags.length > 0, `${one.id}: tags`)
  }
})

test('every entry has its picture, and every picture its entry and credit', async () => {
  const files = (await readdir(new URL('art/', library))).sort()
  assert.deepEqual(files, entries.map(one => `${one.id}.png`).sort())
  const credits = await readFile(new URL('ATTRIBUTION.md', library), 'utf8')
  for (const { id, sourceUrl } of entries) {
    assert.ok(credits.includes(sourceUrl), `${id}: run tools/build-library.mjs`)
    const png = await readFile(new URL(`art/${id}.png`, library))
    assert.equal(png.readUInt32BE(16), 480, `${id}: width`)
    assert.equal(png[28], 0, `${id}: interlaced`)
  }
})
