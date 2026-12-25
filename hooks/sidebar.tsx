import type { EngineInterface } from 'claude-code'

import type { Prefs, View } from '../types'
import { applyWallpaper, attempt, removeWallpaper, surprise } from './actions'
import { allWallpapers, drawPreviews } from './art'
import type { Wallpaper } from './art'
import { browse } from './catalogue'
import { addPanel, appearancePanel, customise, heart, kitOf, picture } from './controls'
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
    <Button key={`tab-${key}`} label={label} variant={view.tab === key ? 'primary' : 'secondary'} onPress={() => setView($, { tab: key, selected: null })} />
  )
  const { label, picks } = quickPicks(all, prefs)
  const thumbs = isPictorial && view.tab === 'wallpaper' ? await drawPreviews($, picks, prefs, 'card') : []
  if (thumbs.includes('loading')) $.ui.invalidate('ui.render')

  return (
    <Box flexDirection="column" gap={1} paddingX={1}>
      <Button key="add" label="+ Add your own wallpaper" variant={view.tab === 'add' ? 'secondary' : 'primary'} onPress={() => setView($, { tab: 'add' })} />
      <Box gap={0.5} flexWrap="wrap">{[tab('wallpaper', 'Current'), tab('browse', 'Browse all'), tab('settings', 'Settings')]}</Box>
      {view.notice !== null && <Text color="warning" size="footnote">{`The wallpaper is not visible here: ${view.notice}`}</Text>}
      {view.tab === 'add' && addPanel($, e, prefs, view, (await $.session.info()).isHosted === true)}
      {view.tab === 'settings' && appearancePanel($, e, prefs, view)}
      {view.tab === 'browse' && (await browse($, e, all, prefs, view))}
      {view.tab === 'wallpaper' && (active ? (
        <Box flexDirection="column" gap={1}>
          {picture($, e, active, hero)}
          <Box flexDirection="column">
            <Text size="heading" weight="semibold">{active.title}</Text>
            <Text dimColor size="footnote">{active.artist}</Text>
          </Box>
          <Box gap={0.5} alignItems="center" flexWrap="wrap">
            <Button key="surprise" label="Surprise me" onPress={() => attempt($, () => surprise($))} />
            <Button key="remove" label="Turn off" onPress={() => attempt($, () => removeWallpaper($))} />
            {heart($, e, prefs, active)}
          </Box>
        </Box>
      ) : (
        <Box flexDirection="column" gap={0.5}>
          <Text size="heading" weight="semibold">No wallpaper yet</Text>
          <Text dimColor>Pick one below, or press Browse all.</Text>
          <Box><Button key="surprise" label="Surprise me" onPress={() => attempt($, () => surprise($))} /></Box>
        </Box>
      ))}
      {view.tab === 'wallpaper' && active && (
        <Box flexDirection="column" gap={1}>
          <Text size="heading" weight="semibold">Adjust</Text>
          {customise($, e, active, prefs, view)}
        </Box>
      )}
      {view.tab === 'wallpaper' && (
        <Box flexDirection="column" gap={0.5}>
          <Text dimColor size="footnote">{label}</Text>
          <Box flexWrap="wrap" justifyContent="space-between" rowGap={0.5}>
            {picks.map((one, i) => (
              <Box key={`pick-box-${one.id}`} width="49%">
                <Button key={`pick-${one.id}`} plain label={`Use ${one.title}`} onPress={() => attempt($, () => applyWallpaper($, one.id))}>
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
