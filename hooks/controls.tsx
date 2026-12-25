import type { Elements, EngineInterface, RenderInput } from 'claude-code'

import type { Appearance, Prefs, View, WallpaperSettings } from '../types'
import { addWallpaper, attempt, pickWallpaper, resetAppearance, resetEverything, resetTweaks, setAppearance, toggleFavourite, tweak } from './actions'
import { settingsOf } from './art'
import type { Preview, Wallpaper } from './art'
import { APPEARANCE_CHOICES, APPEARANCE_RANGES, CHOICES, INKS, PRESETS, RANGES, cleanGlyphs } from './settings'
import type { Choice, Range } from './settings'
import { savePrefs, setView } from './store'

export type PaneInput = RenderInput<'Pane'>
export type Kit = Pick<Elements['vscode'], 'Box' | 'Text' | 'Button' | 'Input' | 'Select' | 'Link' | 'Progress'>
export function kitOf($: EngineInterface, e: PaneInput): Kit {
  return $.ui.resolve(e)
}


type Group = View['group']
export const GROUPS: Record<Group, { label: string; keys: (keyof WallpaperSettings)[] }> = {
  look: { label: 'Look', keys: ['opacity', 'brightness', 'contrast', 'glow', 'calm'] },
  colour: { label: 'Colour', keys: ['colorMode', 'colorA', 'colorB', 'saturation'] },
  characters: { label: 'ASCII', keys: ['glyphs', 'customGlyphs', 'density', 'detail', 'quality'] },
  layout: { label: 'Size', keys: ['scale', 'positionX', 'positionY'] },
  motion: { label: 'Motion', keys: ['motion', 'speed'] },
}

/** `ui.message` names a slider by its key alone, so the key says what it sets. */
export const sliderKey = (scope: string, field: string) => `set:${scope}:${field}`
export function parseSliderKey(key: string) {
  const [kind, scope, field] = key.split(':')
  return kind === 'set' && scope && field ? { scope, field } : undefined
}

/** A slider where the app can run one, and two buttons where it cannot. */
function rangeRow($: EngineInterface, e: PaneInput, hasClients: boolean, scope: string, field: string, range: Range, value: number, set: (value: number) => void) {
  if (e.surface === 'desktop' && hasClients) {
    const { Client } = $.ui.resolve(e)
    return <Client key={sliderKey(scope, field)} module="./slider.tsx" props={{ ...range, value }} width="100%" height={2} />
  }
  const { Box, Text, Button } = kitOf($, e)
  const step = Math.max(range.step, Math.round((range.max - range.min) / 20))
  return (
    <Box justifyContent="space-between" gap={1}>
      <Text>{range.label}</Text>
      <Box gap={1}>
        <Button key={`${field}-less`} plain label="−" onPress={() => set(Math.max(range.min, value - step))} />
        <Text tabular>{`${value}${range.unit}`}</Text>
        <Button key={`${field}-more`} plain label="+" onPress={() => set(Math.min(range.max, value + step))} />
      </Box>
    </Box>
  )
}

/** A few options side by side, or a menu when there are many. */
function choiceRow(ui: Kit, field: string, label: string, options: Choice[], value: string, set: (value: string) => void) {
  const { Box, Text, Button, Select } = ui
  if (options.length > 4) return <Select key={field} label={label} options={options} value={value} onSelect={set} />
  return (
    <Box flexDirection="column" gap={0.25}>
      <Text size="footnote">{label}</Text>
      <Box gap={0.5} flexWrap="wrap">
        {options.map(one => (
          <Button
            key={`${field}-${one.value}`}
            label={one.label}
            variant={one.value === value ? 'primary' : 'secondary'}
            onPress={() => set(one.value)}
          />
        ))}
      </Box>
    </Box>
  )
}

/** Stands in both the wallpaper's own settings and the shared ones, since it is what people look for first. */
function behindText($: EngineInterface, ui: Kit, { appearance }: Prefs) {
  return choiceRow(ui, 'behindText', 'Blur behind the text', APPEARANCE_CHOICES.behindText, appearance.behindText, value =>
    void attempt($, () => setAppearance($, { behindText: value as Appearance['behindText'] })),
  )
}

function inkRow(ui: Kit, field: string, label: string, value: string, set: (value: string) => void) {
  const { Box, Text, Button, Input } = ui
  return (
    <Box flexDirection="column" gap={0.25}>
      <Text size="footnote">{label}</Text>
      <Box gap={0.5} flexWrap="wrap">
        {INKS.map(ink => (
          <Button key={`${field}-${ink.label}`} label={ink.label} plain onPress={() => set(ink.value)}>
            <Text color={ink.value}>{ink.value === value ? '◉' : '●'}</Text>
          </Button>
        ))}
      </Box>
      <Input key={`${field}-hex`} label="Hex colour" placeholder="#e8b88a" value={value} submitLabel="Use" onSubmit={text => set(text.trim())} />
    </Box>
  )
}

/** The settings of one wallpaper, a group at a time. */
export function customise($: EngineInterface, e: PaneInput, wallpaper: Wallpaper, prefs: Prefs, view: View) {
  const ui = kitOf($, e)
  const { Box, Text, Button, Input } = ui
  const { id } = wallpaper
  const now = settingsOf(wallpaper, prefs)
  const set = (change: Partial<WallpaperSettings>) => void attempt($, () => tweak($, id, change))
  const range = (field: keyof typeof RANGES) =>
    rangeRow($, e, view.hasClients, id, field, RANGES[field], now[field], value => set({ [field]: value }))
  const choice = (field: keyof typeof CHOICES, label: string, options: Choice[] = CHOICES[field]) =>
    choiceRow(ui, field, label, options, now[field], value => set({ [field]: value }))
  const ink = (field: 'colorA' | 'colorB', label: string) =>
    inkRow(ui, field, label, now[field], value =>
      /^#[0-9a-f]{6}$/i.test(value) ? set({ [field]: value }) : $.ui.toast('Use a six-digit colour such as #e8b88a'),
    )
  const isAnimated = (wallpaper.own?.frames ?? 1) > 1
  const changed = prefs.tweaks[id] ?? {}
  const group = GROUPS[view.group]

  const isPreset = (one: Partial<WallpaperSettings>) => Object.entries(one).every(([key, value]) => now[key as keyof WallpaperSettings] === value)

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column" gap={0.25}>
        <Text size="footnote">Quick style</Text>
        <Box gap={0.5}>
          {PRESETS.map(one => (
            <Button key={`preset-${one.label}`} label={one.label} variant={isPreset(one.settings) ? 'primary' : 'secondary'} onPress={() => set(one.settings)} />
          ))}
        </Box>
      </Box>
      {behindText($, ui, prefs)}
      <Box columnGap={1.5} flexWrap="wrap">
        {(Object.keys(GROUPS) as Group[]).map(key => (
          <Button key={`group-${key}`} plain label={GROUPS[key].label} onPress={() => setView($, { group: key })}>
            <Text weight={key === view.group ? 'semibold' : 'regular'} dimColor={key !== view.group} underline={key === view.group}>
              {GROUPS[key].label}
            </Text>
          </Button>
        ))}
      </Box>
      {view.group === 'look' && [range('opacity'), range('brightness'), range('contrast'), range('glow'), prefs.appearance.behindText === 'column' && range('calm')]}
      {view.group === 'colour' && [
        choice('colorMode', 'Colour'),
        now.colorMode === 'original' ? range('saturation') : ink('colorA', now.colorMode === 'mono' ? 'Ink' : 'Highlights'),
        now.colorMode === 'duotone' && ink('colorB', 'Shadows'),
      ]}
      {view.group === 'characters' && [
        choice('glyphs', 'Style'),
        now.glyphs === 'custom' && (
          <Input
            key="customGlyphs"
            label="Characters, lightest first"
            placeholder=". : + *"
            value={now.customGlyphs}
            submitLabel="Use"
            onSubmit={text =>
              cleanGlyphs(text) === '' ? $.ui.toast('Type one or more characters to draw with') : set({ customGlyphs: cleanGlyphs(text) })
            }
          />
        ),
        range('density'),
        range('detail'),
        choice('quality', 'Sharpness'),
      ]}
      {view.group === 'layout' && [
        range('scale'),
        // At 100% the whole picture shows, so there is nothing to move.
        now.scale > 100 && range('positionX'),
        now.scale > 100 && range('positionY'),
      ]}
      {view.group === 'motion' && [
        choice('motion', 'Animation', CHOICES.motion.filter(one => one.value !== 'play' || isAnimated)),
        now.motion !== 'still' && range('speed'),
        prefs.appearance.motion === 'off' && <Text dimColor size="footnote">Animation is off for every wallpaper, in Settings.</Text>,
      ]}
      <Box gap={1.5}>
        {group.keys.some(key => key in changed) && (
          <Button key="reset-group" plain dimColor label={`Undo ${group.label} changes`} onPress={() => attempt($, () => resetTweaks($, id, group.keys))} />
        )}
        {Object.keys(changed).length > 0 && (
          <Button
            key="reset-all"
            plain
            dimColor
            label="Undo all changes"
            onPress={() => attempt($, async () => { await resetTweaks($, id); $.ui.toast(`${wallpaper.title} is back to its defaults`) })}
          />
        )}
      </Box>
    </Box>
  )
}

/** Image, GIF or video in; wallpaper out. */
export function addPanel($: EngineInterface, e: PaneInput, prefs: Prefs, view: View, isRemote: boolean) {
  const ui = kitOf($, e)
  const { Box, Text, Button, Input, Progress } = ui
  const { phase, message } = view.import
  const isConverting = phase === 'converting'
  return (
    <Box flexDirection="column" gap={1}>
      <Text size="heading" weight="semibold">Add your own wallpaper</Text>
      <Text dimColor>
        Turns any image, GIF or video into ASCII art. The whole picture is used, and your file is never changed.
      </Text>
      {!isConverting && (
        <Box gap={1}>
          <Button key="choose" variant="primary" label={phase === 'picking' ? 'Waiting for a file…' : 'Choose a file…'} onPress={() => pickWallpaper($)} />
        </Box>
      )}
      {!isConverting && (
        <Input
          key="path"
          label="Or paste its path"
          placeholder="~/Pictures/sunset.jpg"
          submitLabel="Convert"
          onSubmit={text => void attempt($, () => addWallpaper($, text))}
        />
      )}
      {isRemote && <Text dimColor size="footnote">This session runs on another machine, so the file has to be on that machine.</Text>}
      {!isConverting &&
        choiceRow(ui, 'clip', 'Take from a video or GIF', [2, 4, 8, 16].map(s => ({ value: String(s), label: `${s} s` })), String(prefs.clipSeconds), value =>
          void attempt($, () => savePrefs($, old => ({ ...old, clipSeconds: Number(value) }))),
        )}
      {(isConverting || phase === 'picking') && <Progress label={message} />}
      {phase === 'done' && (
        <Box flexDirection="column" gap={0.5}>
          <Text color="success">{message}</Text>
          <Button key="tune" label="Adjust it" onPress={() => setView($, { tab: 'wallpaper' })} />
        </Box>
      )}
      {phase === 'error' && <Text color="error">{message}</Text>}
      <Text dimColor size="footnote">
        PNG and GIF always work. JPEG, WebP and HEIC use your system’s own converter, and videos need ffmpeg.
      </Text>
    </Box>
  )
}

/** How the glass, the sidebar and all motion behave, whichever wallpaper is on. */
export function appearancePanel($: EngineInterface, e: PaneInput, prefs: Prefs, view: View) {
  const ui = kitOf($, e)
  const { Box, Text, Button } = ui
  const { appearance } = prefs
  const set = (change: Partial<Appearance>) => void attempt($, () => setAppearance($, change))
  const range = (field: keyof typeof APPEARANCE_RANGES) =>
    rangeRow($, e, view.hasClients, 'appearance', field, APPEARANCE_RANGES[field], appearance[field], value => set({ [field]: value }))
  const choice = (field: keyof typeof APPEARANCE_CHOICES, label: string) =>
    choiceRow(ui, `appearance-${field}`, label, APPEARANCE_CHOICES[field], appearance[field], value => set({ [field]: value }))
  return (
    <Box flexDirection="column" gap={1}>
      <Text size="heading" weight="semibold">Settings for every wallpaper</Text>
      {behindText($, ui, prefs)}
      {appearance.behindText === 'column' && [range('blur'), range('panelOpacity'), choice('tint', 'Blur tint')]}
      {choice('sidebar', 'Menu background')}
      {choice('scheme', 'Light or dark')}
      {choice('motion', 'Animation')}
      {choiceRow(ui, 'isFading', 'Fade in a new wallpaper', [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }], appearance.isFading ? 'on' : 'off', value =>
        set({ isFading: value === 'on' }),
      )}
      {choice('launcher', 'Where the Wallpaper button is')}
      <Box gap={1} flexWrap="wrap">
        <Button key="reset-appearance" label="Reset these settings" onPress={() => attempt($, () => resetAppearance($))} />
        {view.confirm === 'everything' ? (
          <Button key="reset-everything" variant="primary" label="Yes, reset everything" onPress={() => attempt($, () => resetEverything($))} />
        ) : (
          <Button key="reset-everything" plain dimColor label="Reset everything…" onPress={() => setView($, { confirm: 'everything' })} />
        )}
      </Box>
      {view.confirm === 'everything' && (
        <Text dimColor size="footnote">Clears the wallpaper, favourites and every setting. Imported wallpapers stay.</Text>
      )}
    </Box>
  )
}

/** A preview, or what stands in for it. */
export function picture($: EngineInterface, e: PaneInput, wallpaper: Wallpaper, preview: Preview | undefined) {
  const { Box, Text } = kitOf($, e)
  if (e.surface === 'terminal') return <Text dimColor>{`◢◣ ${wallpaper.title}`}</Text>
  if (typeof preview === 'object') {
    const { Svg } = $.ui.resolve(e)
    return <Svg source={preview.svg} alt={`Preview of ${wallpaper.title}`} />
  }
  return (
    <Box height={6} alignItems="center" justifyContent="center" borderStyle="round" borderColor="promptBorder">
      <Text dimColor size="footnote">{preview === 'broken' ? 'This picture could not be read' : 'Drawing…'}</Text>
    </Box>
  )
}

/** Keeps a wallpaper among the favourites, or lets it go. */
export function heart($: EngineInterface, e: PaneInput, prefs: Prefs, one: Wallpaper) {
  const { Button, Text } = kitOf($, e)
  const isLoved = prefs.favourites.includes(one.id)
  return (
    <Button
      key={`heart-${one.id}`}
      plain
      label={isLoved ? `Remove ${one.title} from favourites` : `Add ${one.title} to favourites`}
      onPress={() => attempt($, () => toggleFavourite($, one.id))}
    >
      <Text color={isLoved ? 'claude' : 'inactive'}>{isLoved ? '♥ Saved' : '♡ Save'}</Text>
    </Button>
  )
}
