import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { register } from '../hooks/register'
import type { LibraryEntry, Prefs } from '../types'
import { GIF, PNG, bytesOf, text } from './fixtures'

const entry = (id: string, title: string, category: string): LibraryEntry => ({
  id, title, category, artist: 'Someone', tags: ['mood'], license: 'CC0', licenseUrl: 'https://example.org/cc0',
  source: 'Example', sourceUrl: `https://example.org/${id}`, image: `https://example.org/${id}.png`,
})
const LIBRARY = [entry('wave', 'The Great Wave', 'Landscapes'), entry('nebula', 'Señor Nebula', 'Space'), entry('broken', 'Broken', 'Space')]

/** A machine beneath the mod: files, programs, the app's theme and panes, all in memory. */
function machine(on: On, { stored, programs = {}, isDrawn = true, env = {} }: {
  stored?: Partial<Prefs>
  programs?: Record<string, (argv: readonly string[]) => { exitCode?: number; stdout?: string; stderr?: string } | undefined>
  isDrawn?: boolean
  env?: Record<string, string>
} = {}) {
  const files = new Map<string, Uint8Array>([['/pics/My cat_01.png', bytesOf(PNG)], ['/pics/shot %d [0].jpg', text('jpeg')], ['/pics/loop.gif', bytesOf(GIF)], ['/pics/film.mp4', text('....ftypisom')]])
  const seen = { toasts: [] as string[], themes: [] as unknown[], open: new Set<string>(), opened: [] as Record<string, unknown>[] }
  const own = (path: string) => {
    if (path.endsWith('/library/catalogue.json')) return text(JSON.stringify(LIBRARY))
    if (path.endsWith('/library/art/broken.png')) return text('oops')
    if (path.includes('/library/art/')) return bytesOf(PNG)
    return files.get(path)
  }
  const need = (path: string) => {
    const file = own(path)
    if (!file) throw new Error(`ENOENT ${path}`)
    return file
  }
  const clock = mock.clock(on, { now: 1_700_000_000_000 })
  let kept = { value: stored as unknown, version: stored ? 1 : 0 }
  on('store.get', (_, e) => ({ value: kept.value, version: kept.version }))
  on('store.set', (_, e) => {
    if (e.ifVersion !== undefined && e.ifVersion !== kept.version) return { value: { isSet: false, version: kept.version } }
    kept = { value: e.value, version: kept.version + 1 }
    return { value: { isSet: true, version: kept.version } }
  })
  mock.env(on, { HOME: '/home/me', ...env })
  on('session.info', () => ({ value: { transcriptPath: '/t', platform: 'linux' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'wallpaper' } }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('fs.stat', (_, e) => ({ value: { kind: 'file', size: need(e.path).length, mtimeMs: 0, isLink: false } }))
  on('fs.read', (_, e) => {
    const file = need(e.path)
    if (e.as !== 'bytes') return { value: new TextDecoder().decode(file) }
    const part = file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length))
    return { value: { base64: part.toBase64(), size: file.length } } as never
  })
  on('fs.write', (_, e) => {
    files.set(e.path, e.base64 === undefined ? text(e.text) : bytesOf(e.base64))
    return { value: undefined }
  })
  on('fs.copy', (_, e) => {
    files.set(e.to, need(e.from))
    return { value: undefined }
  })
  on('fs.remove', (_, e) => {
    files.delete(e.path)
    return { value: undefined }
  })
  on('process.run', (_, e) => {
    const answer = programs[e.argv[0]!]?.(e.argv)
    if (!answer) throw new Error('ENOENT')
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...answer } }
  })
  on('theme.set', (_, e) => {
    seen.themes.push(e)
    return { value: isDrawn ? { isDrawn: true, requestId: 'backdrop' } : { isDrawn: false, reason: 'no desktop app is attached' } }
  })
  on('theme.clear', () => {
    seen.themes.push(null)
    return { value: { isDrawn: false, reason: 'cleared' } }
  })
  on('ui.open', (_, e) => {
    seen.open.add(e.id)
    seen.opened.push(e)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    seen.open.delete(e.id)
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: [...seen.open].map(id => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })) }))
  on('ui.toast', (_, e) => {
    if (e.text) seen.toasts.push(e.text)
    return { value: undefined }
  })
  /** As another chat would. */
  const change = (value: Prefs) => void (kept = { value, version: kept.version + 1 })
  return { files, ...seen, change, clock, prefs: () => kept.value as Prefs }
}

const start = ($: Engine) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
const pane = (requestId: string, bodyColumns: number, placement: 'dock' | 'full' | 'widget' = 'dock') =>
  ({
    plugin: 'wallpaper', component: 'Pane', requestId,
    props: { title: 'x', isFocused: false, bodyColumns, placement, scroll: { offset: 0, bodyRows: 50 }, view: {} },
  }) as const
const SIDEBAR = pane('wallpaper', 46)
const LIBRARY_PANE = pane('wallpaper-library', 130, 'full')
const BACKDROP = {
  plugin: 'wallpaper', component: 'Backdrop', requestId: 'backdrop',
  props: { scene: 'wallpaper', plugin: 'wallpaper', glass: false },
} as const

test('a first session invites, and shows only the button', async ($, on) => {
  const { toasts, themes, prefs } = machine(on)
  await start($)
  expect(toasts.length).toBe(1)
  expect(themes).toMatchObject([{ backdrop: { glass: false } }])
  expect(prefs().hasWelcomed).toBe(true)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  expect(await ui.find({ text: /No wallpaper yet/ })).toBeDefined()
  await ui.unmount()
})

test('adding your own comes first in both panes, on every surface', async ($, on) => {
  machine(on, { stored: { active: 'wave' } })
  await start($)
  for (const surface of ['desktop', 'vscode', 'mobile', 'terminal'] as const)
    for (const where of [SIDEBAR, LIBRARY_PANE, pane('wallpaper-library', 40), pane('wallpaper', 20, 'widget')]) {
      const ui = await $.ui.mount({ ...where, surface })
      const [first] = await ui.findAll({ type: 'Button' })
      if (where.props.placement !== 'widget') expect(first?.key).toBe('add')
      await ui.unmount()
    }
})

test('applying, tuning, favouriting and removing all persist', async ($, on) => {
  const { themes, toasts, prefs } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...LIBRARY_PANE, surface: 'desktop' })
  await ui.press({ key: 'open-wave' })
  await ui.press({ key: 'apply' })
  expect(prefs().active).toBe('wave')
  expect(themes.at(-1)).toMatchObject({ backdrop: { scene: 'wallpaper', glass: { blur: 18, opacity: 0.68 } } })
  expect(toasts.at(-1)).toBe('The Great Wave is now your wallpaper')

  await ui.post(35, { in: 'set:wave:contrast' })
  await ui.post(95, { in: 'set:wave:contrast' })
  expect(prefs().tweaks).toEqual({ wave: { contrast: 95 } })
  await ui.press({ key: 'heart-wave' })
  expect(prefs().favourites).toEqual(['wave'])
  await ui.press({ key: 'reset-group' })
  expect(prefs().tweaks).toEqual({})
  await ui.press({ key: 'remove' })
  expect(prefs().active).toBe(null)
  expect(themes.at(-1)).toMatchObject({ backdrop: { glass: false } })
  await ui.unmount()
})

test('every control of every group changes its setting', async ($, on) => {
  const { prefs } = machine(on, { stored: { active: 'wave' } })
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  const tweaks = async () => prefs().tweaks.wave ?? {}
  await ui.press({ key: 'group-colour' })
  await ui.press({ key: 'colorMode-duotone' })
  await ui.press({ key: 'colorA-Rose' })
  await ui.input({ key: 'colorB-hex', text: '#123456' })
  await ui.input({ key: 'colorB-hex', text: 'blue' }) // refused with a toast
  expect(await tweaks()).toEqual({ colorMode: 'duotone', colorA: '#f08fb0', colorB: '#123456' })
  await ui.press({ key: 'group-characters' })
  await ui.select({ key: 'glyphs', value: 'custom' })
  await ui.input({ key: 'customGlyphs', text: '. + *' })
  await ui.press({ key: 'quality-high' })
  expect(await tweaks()).toMatchObject({ glyphs: 'custom', customGlyphs: '.+*', quality: 'high' })
  await ui.press({ key: 'group-motion' })
  await ui.press({ key: 'motion-drift' })
  await ui.press({ key: 'group-layout' })
  await ui.post(180, { in: 'set:wave:scale' })
  expect(await tweaks()).toMatchObject({ motion: 'drift', scale: 180 })
  await ui.press({ key: 'reset-all' })
  expect(await tweaks()).toEqual({})
  await ui.unmount()
})

test('without a slider, the two buttons do the same', async ($, on) => {
  const { prefs } = machine(on, { stored: { active: 'wave' } })
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'vscode' })
  await ui.press({ key: 'opacity-more' })
  expect(prefs().tweaks.wave).toEqual({ opacity: 95 })
  await ui.unmount()
})

test('the slider follows the pointer and tells the mod once, on release', async ($, on) => {
  const { prefs } = machine(on, { stored: { active: 'wave' } })
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  const slider = 'set:wave:density'
  await ui.press({ key: 'group-characters' })
  await ui.resize({ in: slider, columns: 41, rows: 2 })
  await ui.pointer({ in: slider, type: 'down', x: 20, y: 1, button: 'left' })
  await ui.pointer({ in: slider, type: 'move', x: 40, y: 1, button: 'left' })
  expect((await ui.find({ in: slider, text: /100%/ }))).toBeDefined()
  expect(prefs().tweaks).toEqual({})
  await ui.pointer({ in: slider, type: 'up', x: 40, y: 1, button: 'left' })
  expect(prefs().tweaks.wave).toEqual({ density: 100 })
  await ui.key({ in: slider, key: 'left' })
  expect(prefs().tweaks.wave).toEqual({ density: 95 })
  await ui.press({ key: 'reset-group' })
  expect((await ui.find({ in: slider, text: /90%/ }))).toBeDefined()
  await ui.unmount()
})

test('appearance settings reach the app and can be reset', async ($, on) => {
  const { themes, opened, prefs } = machine(on, { stored: { active: 'wave' } })
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  await ui.press({ key: 'tab-settings' })
  await ui.post(40, { in: 'set:appearance:blur' })
  await ui.post(30, { in: 'set:appearance:panelOpacity' })
  await ui.select({ key: 'appearance-tint', value: '#0f1420' })
  await ui.press({ key: 'appearance-scheme-dark' })
  expect(themes.at(-1)).toMatchObject({ backdrop: { glass: { blur: 40, opacity: 0.3, tint: '#0f1420' } }, overrideColorScheme: 'dark' })
  await ui.press({ key: 'appearance-sidebar-clear' })
  expect(opened.at(-1)).toMatchObject({ id: 'wallpaper', backgroundColor: 'transparent' })
  const behind = await $.ui.mount({ ...BACKDROP, surface: 'desktop' })
  const veil = async () => /fill="url\(#[a-z]+v\)"/.test(String((await behind.find({ type: 'Svg' }))?.props.source))
  expect(await veil()).toBe(true)
  await ui.press({ key: 'tab-wallpaper' })
  await ui.press({ key: 'behindText-none' }) // takes both the app's band and the scene's own fade away
  expect(themes.at(-1)).toMatchObject({ backdrop: { glass: { blur: 0, opacity: 0 } } })
  expect(await veil()).toBe(false)
  await ui.press({ key: 'behindText-words' })
  expect(themes.at(-1)).toMatchObject({ backdrop: { glass: { opacity: 0 } }, style: { AssistantMessage: { backgroundColor: 'surface-0' } } })
  await behind.unmount()
  await ui.press({ key: 'tab-settings' })
  await ui.press({ key: 'reset-appearance' })
  expect(prefs().appearance).toMatchObject({ behindText: 'column', blur: 18, scheme: 'auto' })
  await ui.press({ key: 'reset-everything' })
  expect(prefs().active).toBe('wave') // asks first
  await ui.press({ key: 'reset-everything' })
  expect(prefs().active).toBe(null)
  await ui.unmount()
})

test('the library searches, filters, sorts and says when nothing is found', async ($, on) => {
  const { prefs } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...LIBRARY_PANE, surface: 'desktop' })
  const cards = async () => (await ui.findAll({ type: 'Button', key: undefined })).map(one => one.key).filter(key => key?.startsWith('open-'))
  expect(await cards()).toEqual(['open-wave', 'open-nebula', 'open-broken'])
  expect(await ui.find({ text: /could not be read/ })).toBeDefined()
  await ui.input({ key: 'search-0', text: 'senor space', kind: 'change' })
  expect(await cards()).toEqual(['open-nebula'])
  await ui.input({ key: 'search-0', text: 'zzz' })
  expect(await ui.find({ text: /Nothing matches/ })).toBeDefined()
  await ui.press({ key: 'clear-search' })
  expect((await ui.find({ key: 'search-1' }))?.props.value).toBe('')
  await ui.press({ key: 'nav-Space' })
  await ui.select({ key: 'sort', value: 'title' })
  expect(await cards()).toEqual(['open-broken', 'open-nebula'])
  expect(prefs()).toMatchObject({ category: 'Space', sort: 'title' })
  await ui.press({ key: 'nav-favourites' })
  expect(await ui.find({ text: /No favourites yet/ })).toBeDefined()
  await ui.unmount()
})

test('an image is converted, applied, renamed and deleted', async ($, on) => {
  const { files, prefs } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...LIBRARY_PANE, surface: 'desktop' })
  await ui.press({ key: 'add' })
  await ui.input({ key: 'path', text: '"/pics/My cat_01.png"' })
  const { active, imports } = prefs()
  expect(imports).toMatchObject([{ id: active, title: 'My cat 01', width: 16, height: 10, frames: 1 }])
  expect(files.get(`/data/art/${active}.rgb`)?.length).toBe(16 * 10 * 3)
  await ui.press({ key: 'tune' })
  await ui.input({ key: 'rename', text: '  Biscuit ' })
  expect(prefs().imports[0]?.title).toBe('Biscuit')
  await ui.press({ key: 'delete' })
  expect(prefs().imports.length).toBe(1) // asks first
  await ui.press({ key: 'delete' })
  expect(prefs()).toMatchObject({ imports: [], active: null })
  expect([...files.keys()].some(path => path.endsWith('.rgb'))).toBe(false)
  expect(files.has('/pics/My cat_01.png')).toBe(true)
  await ui.unmount()
})

test('a GIF plays without ffmpeg, a video asks for it, and a failure leaves nothing behind', async ($, on) => {
  const { files, prefs } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  await ui.press({ key: 'add' })
  await ui.input({ key: 'path', text: '/pics/film.mp4' })
  expect(await ui.find({ text: /ffmpeg\. Install/ })).toBeDefined()
  await ui.input({ key: 'path', text: '/pics/none.png' })
  expect(await ui.find({ text: /There is no file/ })).toBeDefined()
  expect([...files.keys()].filter(path => path.startsWith('/data')).every(path => path.endsWith('.keep'))).toBe(true)
  await ui.input({ key: 'path', text: '/pics/loop.gif' })
  expect(prefs().imports[0]).toMatchObject({ frames: 3, durationMs: 300 })
  await ui.press({ key: 'tune' })
  await ui.press({ key: 'group-motion' })
  expect(await ui.find({ key: 'motion-play' })).toBeDefined()
  await ui.unmount()
})

test('a video goes through ffmpeg from the system file dialog, its path never read as an option', async ($, on) => {
  const seen: (readonly string[])[] = []
  const world: ReturnType<typeof machine> = machine(on, {
    programs: {
      zenity: () => ({ stdout: '/pics/film.mp4\n' }),
      ffmpeg: argv => {
        seen.push(argv)
        if (argv.includes('-hide_banner')) return { exitCode: 1, stderr: 'Input #0, mov,mp4\n  Duration: 00:00:09.50, start: 0' }
        const out = argv.at(-1)!
        if (out.startsWith('file:')) {
          const frame = [...text('P6\n2 1\n255\n'), 1, 2, 3, 4, 5, 6]
          world.files.set(out.slice(5), new Uint8Array([...frame, ...frame]))
        }
        return {}
      },
    },
  })
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  await ui.press({ key: 'add' })
  await ui.press({ key: 'clip-2' })
  await ui.press({ key: 'choose' })
  expect(world.prefs().imports[0]).toMatchObject({ title: 'Film', frames: 2, durationMs: 2000 })
  expect(seen.at(-1)).toContain('file:/pics/film.mp4')
  expect([...world.files.keys()].some(path => path.endsWith('.tmp'))).toBe(false)
  await ui.unmount()
})

test('a name ffmpeg would read as a pattern is read under another one', async ($, on) => {
  let input = ''
  const { files, prefs } = machine(on, {
    programs: { ffmpeg: argv => {
      if (argv.includes('-i')) input = argv[argv.indexOf('-i') + 1]!
      if (argv.at(-1)?.startsWith('file:/data')) files.set(argv.at(-1)!.slice(5), new Uint8Array([...text('P6\n1 1\n255\n'), 1, 2, 3]))
      return {}
    } },
  })
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  await ui.press({ key: 'add' })
  await ui.input({ key: 'path', text: '/pics/shot %d [0].jpg' })
  expect(input).toMatch(/^file:\/data\/art\/own-\w+\.src$/)
  expect(prefs().imports[0]?.title).toBe('Shot %d [0]')
  expect([...files.keys()].some(path => path.endsWith('.src'))).toBe(false)
  await ui.unmount()
})

test('closing the file dialog changes nothing; a missing one says what to do', async ($, on) => {
  let isClosed = true
  machine(on, { programs: { zenity: () => (isClosed ? { exitCode: 1 } : undefined) } })
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  await ui.press({ key: 'add' })
  await ui.press({ key: 'choose' })
  expect((await ui.find({ key: 'choose' }))?.props.label).toBe('Choose a file…')
  isClosed = false
  await ui.press({ key: 'choose' })
  expect(await ui.find({ text: /No file dialog is available/ })).toBeDefined()
  await ui.unmount()
})

test('a restart brings the wallpaper back, in both apps that draw one', async ($, on) => {
  const { themes, toasts } = machine(on, { stored: { active: 'nebula', hasWelcomed: true } })
  await start($)
  expect(themes.length).toBe(1)
  expect(toasts).toEqual([])
  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BACKDROP, surface })
    expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe('Wallpaper: Señor Nebula')
    await ui.unmount()
  }
})

test('clearing the conversation keeps the wallpaper', async ($, on) => {
  const { themes } = machine(on, { stored: { active: 'wave' } })
  on('classic.SessionStart', () => ({}))
  await $.classic.SessionStart({ source: 'clear' }) // nothing was read before it, as after a clear
  expect(themes).toHaveLength(1)
  const ui = await $.ui.mount({ ...BACKDROP, surface: 'desktop' })
  expect(await ui.find({ type: 'Svg' })).toBeDefined()
  await ui.unmount()
})

test('the button at the top right is drawn with a wallpaper or without, and gone when hidden', async ($, on) => {
  const { prefs } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...BACKDROP, surface: 'desktop' })
  const source = async () => String((await ui.find({ type: 'Svg' }))?.props.source ?? '')
  expect(await source()).toMatch(/>Wallpaper<\/text>/)
  const menu = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  await menu.press({ key: 'pick-wave' })
  expect(await source()).toMatch(/class="D"[\s\S]*>Wallpaper<\/text><\/g><\/svg><\/g><\/svg>$/)
  await menu.press({ key: 'tab-settings' })
  await menu.press({ key: 'appearance-launcher-hidden' })
  expect(prefs().appearance.launcher).toBe('hidden')
  expect(await source()).not.toMatch(/>Wallpaper</)
  await menu.unmount()
  await ui.unmount()
})

test('a click on the corner opens the menu, one elsewhere does nothing', async () => {
  // The test engine raises no `ui.pointer`, so the hook itself is called, on an engine of three calls.
  const hooks = new Map<string, Function>()
  register(((event: string, ...rest: unknown[]) => hooks.set(event, rest.at(-1) as Function)) as never, {} as never)
  const opened: string[] = []
  const engine = {
    state: { get: async () => ({ value: undefined, version: 0 }), set: async () => ({ isSet: true, version: 1 }) },
    store: { get: async () => undefined },
    ui: { panes: async () => [], open: async ({ id }: { id: string }) => (opened.push(id), { isPlaced: true }), toast: (text: string) => opened.push(text) },
  }
  const click = (x: number, y: number, scene = 'wallpaper') => hooks.get('ui.pointer')!(engine, { surface: 'desktop', scene, x, y }, () => ({}))
  await click(0.5, 0.5)
  await click(0.95, 0.06, 'another')
  expect(opened).toEqual([])
  await click(0.95, 0.06)
  expect(opened).toEqual(['wallpaper'])
})

test('an open chat takes over the wallpaper another chat chose', async ($, on) => {
  const { themes, prefs, change } = machine(on, { stored: { active: 'wave' } })
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  await start($)
  const attach = () => $.session.attach({ surface: 'desktop', clientId: 'page' })
  await attach()
  expect(themes).toHaveLength(1) // nothing changed, nothing set
  change({ ...prefs(), active: 'nebula' })
  await attach()
  expect(themes).toHaveLength(2)
  const ui = await $.ui.mount({ ...BACKDROP, surface: 'desktop' })
  expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe('Wallpaper: Señor Nebula')
  await ui.unmount()
})

test('another chat’s change shows within seconds, with nobody touching this one', async ($, on) => {
  const { clock, prefs, change } = machine(on, { stored: { active: 'wave' } })
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  await start($)
  await $.session.attach({ surface: 'desktop', clientId: 'page' })
  change({ ...prefs(), active: 'nebula', tweaks: { nebula: { opacity: 40 } } })
  await clock.advance(3000)
  const ui = await $.ui.mount({ ...BACKDROP, surface: 'desktop' })
  expect((await ui.find({ type: 'Svg' }))?.props).toMatchObject({ alt: 'Wallpaper: Señor Nebula' })
  await ui.unmount()
})

test('the art keeps to the width the app gives the chat', async ($, on) => {
  machine(on, { stored: { active: 'wave' } })
  await start($)
  const beside = (floatColumns: number) => $.ui.mount({
    plugin: 'wallpaper', component: 'BesidePrompt', requestId: 'beside', surface: 'desktop',
    props: { maxColumns: 0, floatRows: 14, floatColumns, isWorking: false, view: {} },
  } as const)
  for (const columns of [164, 200]) {
    const cell = await beside(columns)
    const ui = await $.ui.mount({ ...BACKDROP, surface: 'desktop' })
    expect(String((await ui.find({ type: 'Svg' }))?.props.source)).toMatch(new RegExp(`translateX\\([^}]*${columns * 8}px[^]*<svg width="${columns * 8}"`))
    await ui.unmount()
    await cell.unmount()
  }
})

test('browsing and choosing happen inside the small menu', async ($, on) => {
  const { opened, prefs } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  await ui.press({ key: 'tab-browse' })
  await ui.press({ key: 'use-nebula' })
  expect(prefs().active).toBe('nebula')
  await ui.press({ key: 'open-wave' })
  await ui.press({ key: 'apply' })
  expect(prefs().active).toBe('wave')
  await ui.press({ key: 'tab-wallpaper' })
  await ui.press({ key: 'surprise' })
  expect(prefs().active).not.toBe('wave')
  await ui.press({ key: 'preset-Vivid' })
  expect(prefs().tweaks[prefs().active!]).toMatchObject({ opacity: 100, calm: 0 })
  expect(opened).toEqual([])
  await ui.unmount()
})

test('another plugin’s backdrop is left alone', async ($, on) => {
  machine(on, { stored: { active: 'wave' } })
  await start($)
  const ui = await $.ui.mount({ ...BACKDROP, surface: 'desktop', props: { ...BACKDROP.props, plugin: 'other' } })
  expect(await ui.keepsBeneath()).toBe(true)
  await ui.unmount()
})

test('the button opens the sidebar and closes it again', async ($, on) => {
  const { open } = machine(on, { stored: { appearance: { launcher: 'beside' } as never } })
  await start($)
  const beside = {
    plugin: 'wallpaper', component: 'BesidePrompt', requestId: 'beside', surface: 'desktop',
    props: { maxColumns: 21, floatRows: 14, floatColumns: 140, isWorking: false, view: {} },
  } as const
  const ui = await $.ui.mount(beside)
  await ui.pointer({ type: 'down', x: 2, y: 1, button: 'left' })
  expect([...open]).toEqual(['wallpaper'])
  await ui.pointer({ type: 'down', x: 2, y: 1, button: 'left' })
  expect([...open]).toEqual([])
  await ui.unmount()
})

test('a cloud session gets a plain button and plain steps, never an element its page cannot run', async ($, on) => {
  const { open, prefs } = machine(on, { stored: { active: 'wave', appearance: { launcher: 'beside' } as never }, env: { CLAUDE_CODE_REMOTE: 'true' } })
  await start($)
  const band = await $.ui.mount({
    plugin: 'wallpaper', component: 'AbovePrompt', requestId: 'band', surface: 'desktop',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {} },
  } as const)
  await band.press({ key: 'launcher' })
  expect([...open]).toEqual(['wallpaper'])
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'desktop' })
  await ui.press({ key: 'opacity-more' })
  expect(prefs().tweaks.wave).toEqual({ opacity: 95 })
  await band.unmount()
  await ui.unmount()
})

test('the command opens, adds, removes and explains itself', async ($, on) => {
  const { open } = machine(on)
  await start($)
  const say = async (args: string) =>
    (await $.command.run({ command: 'wallpaper', args, origin: { kind: 'human' }, presentation: { isFullscreen: false, columns: 80 } } as never))?.text
  await say('')
  await say('library')
  expect([...open]).toEqual(['wallpaper', 'wallpaper-library'])
  expect(await say('add /pics/My cat_01.png')).toBe('My cat 01 is now your wallpaper.')
  expect(await say('add /nope')).toMatch(/There is no file/)
  expect(await say('off')).toBe('Wallpaper turned off.')
  expect(await say('dance')).toMatch(/Try \/wallpaper/)
})

test('where no app can draw a wallpaper, the sidebar says so', async ($, on) => {
  machine(on, { isDrawn: false })
  await start($)
  const ui = await $.ui.mount({ ...SIDEBAR, surface: 'terminal' })
  await ui.press({ key: 'pick-wave' })
  expect(await ui.find({ text: /not visible here: no desktop app is attached/ })).toBeDefined()
  await ui.unmount()
})
