import type { EngineInterface } from 'claude-code'

import type { Prefs, View } from '../types'
import { applyWallpaper, attempt, openCatalogue, removeWallpaper, toggleFavourite } from './actions'
import { allWallpapers, drawPreviews } from './art'
import type { Wallpaper } from './art'
import { addPanel, appearancePanel, customise, kitOf, picture } from './controls'
import type { PaneInput } from './controls'
import { readPrefs, setView, readView } from './store'

/** Recent and favourite wallpapers worth one press, the active one aside. */
function quickPicks(all: Wallpaper[], prefs: Prefs): { label: string; picks: Wallpaper[] } {
  const known = new Map(all.map(one => [one.id, one]))
  const ids = [...new Set([...prefs.favourites, ...prefs.recent])].filter(id => id !== prefs.active)
  const picks = ids.flatMap(id => known.get(id) ?? []).slice(0, 4)
  return picks.length > 0 ? { label: 'Favourites and recent', picks } : { label: 'A few to start with', picks: all.filter(one => one.id !== prefs.active).slice(0, 4) }
}

export async function sidebar($: EngineInterface, e: PaneInput) {
  const ui = kitOf($, e)
  const { Box, Text, Button } = ui
  const [prefs, view] = [await readPrefs($), await readView($)]
  const all = await allWallpapers($, prefs)
  const active = all.find(one => one.id === prefs.active)
  const isPictorial = e.surface !== 'terminal'
  const [hero] = active && isPictorial ? await drawPreviews($, [active], prefs, 'hero') : []

  if (e.props.placement === 'widget') {
    return (
      <Box flexDirection="column" gap={0.5}>
        {active && picture($, e, active, hero)}
        <Text weight="semibold">{active?.title ?? 'No wallpaper yet'}</Text>
      </Box>
    )
  }

  const tab = (key: View['tab'], label: string) => (
    <Button key={`tab-${key}`} plain label={label} onPress={() => setView($, { tab: key })}>
      <Text weight={view.tab === key ? 'semibold' : 'regular'} dimColor={view.tab !== key}>{label}</Text>
    </Button>
  )
  const { label, picks } = quickPicks(all, prefs)
  const thumbs = isPictorial && view.tab === 'wallpaper' ? await drawPreviews($, picks, prefs, 'card') : []
  if (thumbs.includes('loading')) $.ui.invalidate('ui.render')

  return (
    <Box flexDirection="column" gap={1} paddingX={1}>
      <Button key="add" label="+ Add your own wallpaper" variant="primary" onPress={() => setView($, { tab: 'add' })} />
      <Box justifyContent="space-between" gap={1}>
        <Box gap={1.5}>{[tab('wallpaper', 'Wallpaper'), tab('settings', 'Appearance')]}</Box>
        <Button key="library" plain label="Library ↗" onPress={() => attempt($, () => openCatalogue($))} />
      </Box>
      {view.notice !== null && <Text color="warning" size="footnote">{`The wallpaper is not visible here: ${view.notice}`}</Text>}
      {view.tab === 'add' && addPanel($, e, prefs, view, (await $.session.info()).isHosted === true)}
      {view.tab === 'settings' && appearancePanel($, e, prefs, view)}
      {view.tab === 'wallpaper' && (active ? (
        <Box flexDirection="column" gap={1}>
          {picture($, e, active, hero)}
          <Box justifyContent="space-between" gap={1}>
            <Box flexDirection="column" flexShrink={1}>
              <Text size="heading" weight="semibold">{active.title}</Text>
              <Text dimColor size="footnote">{active.artist}</Text>
            </Box>
            <Box gap={1} alignItems="center" flexShrink={0}>
              {heart($, e, prefs, active)}
              <Button key="remove" label="Remove" onPress={() => attempt($, () => removeWallpaper($))} />
            </Box>
          </Box>
          {customise($, e, active, prefs, view)}
        </Box>
      ) : (
        <Box flexDirection="column" gap={0.5}>
          <Text size="heading" weight="semibold">Nothing on the wall yet</Text>
          <Text dimColor>Pick one below, open the library, or bring your own picture.</Text>
        </Box>
      ))}
      {view.tab === 'wallpaper' && (
        <Box flexDirection="column" gap={0.5}>
          <Text dimColor size="footnote">{label}</Text>
          <Box flexWrap="wrap" justifyContent="space-between" rowGap={0.5}>
            {picks.map((one, i) => (
              <Box key={`pick-box-${one.id}`} width="49%">
                <Button key={`pick-${one.id}`} plain label={`Apply ${one.title}`} onPress={() => attempt($, () => applyWallpaper($, one.id))}>
                  {isPictorial && picture($, e, one, thumbs[i])}
                  <Text size="footnote" maxLines={1}>{one.title}</Text>
                </Button>
              </Box>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  )
}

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
      <Text color={isLoved ? 'claude' : 'inactive'}>{isLoved ? '♥' : '♡'}</Text>
    </Button>
  )
}
