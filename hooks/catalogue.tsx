import type { EngineInterface } from 'claude-code'

import type { Prefs, Sort, View } from '../types'
import { applyWallpaper, attempt, deleteWallpaper, openCatalogue, removeWallpaper, renameWallpaper } from './actions'
import { allWallpapers, drawPreviews } from './art'
import type { Wallpaper } from './art'
import { addPanel, appearancePanel, customise, heart, kitOf, picture } from './controls'
import type { PaneInput } from './controls'
import { readPrefs, savePrefs, setView, readView } from './store'

const NAV_COLUMNS = 24
const SORTS: { value: Sort; label: string }[] = [
  { value: 'featured', label: 'Featured' },
  { value: 'title', label: 'By title' },
  { value: 'artist', label: 'By artist' },
  { value: 'recent', label: 'Recently used' },
]

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The wallpapers in a section that match every word of the search, in the chosen order. */
export function find(all: Wallpaper[], prefs: Pick<Prefs, 'category' | 'sort' | 'favourites' | 'recent'>, query: string): Wallpaper[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  const { category, sort, favourites, recent } = prefs
  const found = all.filter(one => {
    if (category === 'favourites' ? !favourites.includes(one.id) : category !== 'all' && one.category !== category) return false
    const text = plain([one.title, one.artist, one.category, ...one.tags].join(' '))
    return words.every(word => text.includes(word))
  })
  const place = (id: string) => (recent.includes(id) ? recent.indexOf(id) : recent.length)
  if (sort === 'title') found.sort((a, b) => a.title.localeCompare(b.title))
  if (sort === 'artist') found.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title))
  if (sort === 'recent') found.sort((a, b) => place(a.id) - place(b.id))
  return found
}

function sections(all: Wallpaper[], prefs: Prefs) {
  const categories = [...new Set(all.flatMap(one => (one.entry ? [one.category] : [])))]
  const known = new Set(all.map(one => one.id))
  return [
    { value: 'all', label: 'All wallpapers', count: all.length },
    { value: 'favourites', label: 'Favourites', count: prefs.favourites.filter(id => known.has(id)).length },
    { value: 'own', label: 'My wallpapers', count: prefs.imports.length },
    ...categories.map(value => ({ value, label: value, count: all.filter(one => one.category === value).length })),
  ]
}

export async function catalogue($: EngineInterface, e: PaneInput) {
  const ui = kitOf($, e)
  const { Box, Text, Button, Select } = ui
  const [prefs, view] = [await readPrefs($), await readView($)]
  const all = await allWallpapers($, prefs)
  const list = sections(all, prefs)
  const isWide = e.props.bodyColumns >= 80
  const columns = isWide ? e.props.bodyColumns - NAV_COLUMNS - 3 : e.props.bodyColumns
  const go = (category: string) => attempt($, () => showSection($, category))
  const isBrowsing = view.tab !== 'add' && view.tab !== 'settings'

  const nav = (
    <Box flexDirection="column" gap={0.5} width={NAV_COLUMNS} flexShrink={0}>
      <Button key="add" label="+ Add your own" variant="primary" onPress={() => setView($, { tab: 'add', selected: null })} />
      <Box flexDirection="column" gap={0.25} paddingTop={0.5}>
        {list.map(({ value, label, count }) => {
          const isHere = isBrowsing && prefs.category === value
          return (
            <Box key={`row-${value}`} justifyContent="space-between" gap={1}>
              <Button key={`nav-${value}`} plain label={label} onPress={() => go(value)}>
                <Text weight={isHere ? 'semibold' : 'regular'} color={isHere ? 'claude' : 'text'}>{label}</Text>
              </Button>
              <Text dimColor tabular size="footnote">{String(count)}</Text>
            </Box>
          )
        })}
      </Box>
      <Box paddingTop={0.5}>
        <Button key="nav-settings" plain label="Settings" onPress={() => setView($, { tab: 'settings', selected: null })}>
          <Text weight={view.tab === 'settings' ? 'semibold' : 'regular'} color={view.tab === 'settings' ? 'claude' : 'text'}>Settings</Text>
        </Button>
      </Box>
    </Box>
  )
  const narrowNav = (
    <Box flexDirection="column" gap={0.5}>
      <Button key="add" label="+ Add your own wallpaper" variant="primary" onPress={() => setView($, { tab: 'add', selected: null })} />
      <Box gap={1} alignItems="center" flexWrap="wrap">
        <Select key="category" label="Section" options={list.map(({ value, label, count }) => ({ value, label: `${label} (${count})` }))} value={prefs.category} onSelect={go} />
        <Button key="nav-settings" label="Settings" onPress={() => setView($, { tab: 'settings', selected: null })} />
      </Box>
    </Box>
  )

  const selected = all.find(one => one.id === view.selected)
  const body =
    view.tab === 'add' ? addPanel($, e, prefs, view, (await $.session.info()).isHosted === true)
    : view.tab === 'settings' ? appearancePanel($, e, prefs, view)
    : selected ? await detail($, e, selected, prefs, view, columns)
    : await grid($, e, all, prefs, view, columns)

  return (
    <Box flexDirection={isWide ? 'row' : 'column'} gap={isWide ? 3 : 1} paddingX={isWide ? 1 : 0}>
      {isWide ? nav : narrowNav}
      <Box flexDirection="column" flexGrow={1} flexShrink={1} {...(isBrowsing ? {} : { width: Math.min(columns, 72) })}>{body}</Box>
    </Box>
  )
}

async function showSection($: EngineInterface, category: string) {
  await setView($, { tab: 'browse', selected: null, page: 0 })
  await savePrefs($, old => ({ ...old, category }))
}

/** The whole library inside the small menu, so finding a wallpaper never leaves it. */
export async function browse($: EngineInterface, e: PaneInput, all: Wallpaper[], prefs: Prefs, view: View) {
  const { Box, Button, Select } = kitOf($, e)
  const columns = e.props.bodyColumns - 2
  const selected = all.find(one => one.id === view.selected)
  if (selected) return detail($, e, selected, prefs, view, columns)
  const options = sections(all, prefs).map(({ value, label, count }) => ({ value, label: `${label} (${count})` }))
  return (
    <Box flexDirection="column" gap={1}>
      <Select key="category" label="Show" options={options} value={prefs.category} onSelect={category => void attempt($, () => showSection($, category))} />
      {await grid($, e, all, prefs, view, columns)}
      <Box justifyContent="center"><Button key="library" plain dimColor label="Open in a large window ↗" onPress={() => attempt($, () => openCatalogue($))} /></Box>
    </Box>
  )
}

async function grid($: EngineInterface, e: PaneInput, all: Wallpaper[], prefs: Prefs, view: View, columns: number) {
  const { Box, Text, Button, Input, Select } = kitOf($, e)
  const across = columns < 56 ? 2 : Math.min(4, Math.floor(columns / 28))
  const perPage = Math.max(6, across * 3)
  const found = find(all, prefs, view.query)
  const pages = Math.max(1, Math.ceil(found.length / perPage))
  const page = Math.min(view.page, pages - 1)
  const shown = found.slice(page * perPage, (page + 1) * perPage)
  const isPictorial = e.surface !== 'terminal'
  const drawings = isPictorial ? await drawPreviews($, shown, prefs, 'card') : []
  if (drawings.includes('loading')) $.ui.invalidate('ui.render')

  return (
    <Box flexDirection="column" gap={1}>
      <Box gap={1} alignItems="flex-end" flexWrap="wrap" justifyContent="space-between">
        <Box flexGrow={1} minWidth={24}>
          <Input
            key={`search-${view.searchField.id}`}
            label="Search"
            placeholder="Title, artist, mood…"
            value={view.searchField.text}
            onInput={query => void setView($, { query, page: 0 })}
            onSubmit={query => void setView($, { query, page: 0 })}
          />
        </Box>
        <Select key="sort" label="Sort" options={SORTS} value={prefs.sort} onSelect={value => void attempt($, () => savePrefs($, old => ({ ...old, sort: value as Sort })))} />
      </Box>
      {found.length === 0 && (
        <Box flexDirection="column" gap={0.5} paddingY={2}>
          <Text weight="semibold">{emptyTitle(prefs.category, view.query)}</Text>
          {view.query !== '' ? (
            <Button key="clear-search" label="Clear the search" onPress={() => setView($, { query: '', page: 0, searchField: { id: view.searchField.id + 1, text: '' } })} />
          ) : (
            <Text dimColor>{prefs.category === 'own' ? 'Add an image, GIF or video and it will live here.' : 'Press the heart on any wallpaper to keep it here.'}</Text>
          )}
        </Box>
      )}
      <Box flexWrap="wrap" columnGap={1} rowGap={1}>
        {shown.map((one, i) => (
          <Box key={`card-${one.id}`} flexDirection="column" gap={0.25} width={Math.floor((columns - (across - 1)) / across)}>
            <Button key={`open-${one.id}`} plain label={`Open ${one.title}`} onPress={() => setView($, { selected: one.id, searchField: { ...view.searchField, text: view.query } })}>
              {picture($, e, one, drawings[i])}
            </Button>
            <Box flexDirection="column">
              <Text weight="medium" maxLines={1}>{one.title}</Text>
              <Text dimColor size="footnote" maxLines={1}>{one.artist}</Text>
            </Box>
            <Box justifyContent="space-between" alignItems="center" gap={1}>
              {prefs.active === one.id ? <Text color="claude">✓ In use</Text> : <Button key={`use-${one.id}`} label="Use" onPress={() => attempt($, () => applyWallpaper($, one.id))} />}
              {heart($, e, prefs, one)}
            </Box>
          </Box>
        ))}
      </Box>
      {pages > 1 && (
        <Box gap={1} alignItems="center" justifyContent="center">
          <Button key="previous" label="Previous" dimColor={page === 0} onPress={() => setView($, { page: Math.max(0, page - 1) })} />
          <Text dimColor tabular>{`${page + 1} of ${pages}`}</Text>
          <Button key="next" label="Next" dimColor={page === pages - 1} onPress={() => setView($, { page: Math.min(pages - 1, page + 1) })} />
        </Box>
      )}
    </Box>
  )
}

const emptyTitle = (category: string, query: string) =>
  query !== '' ? `Nothing matches “${query}”` : category === 'own' ? 'You have not added a wallpaper yet' : 'No favourites yet'

async function detail($: EngineInterface, e: PaneInput, one: Wallpaper, prefs: Prefs, view: View, columns: number) {
  const { Box, Text, Button, Input, Link } = kitOf($, e)
  const [hero] = e.surface === 'terminal' ? [] : await drawPreviews($, [one], prefs, 'hero')
  const isActive = prefs.active === one.id
  const isSplit = columns >= 84
  const { entry, own } = one
  const fact = (label: string, value: string, href?: string) => (
    <Box gap={1}>
      <Text dimColor size="footnote">{label}</Text>
      {href ? <Link href={href} label={value} /> : <Text size="footnote">{value}</Text>}
    </Box>
  )
  return (
    <Box flexDirection="column" gap={1}>
      <Box><Button key="back" label="← Back to all wallpapers" onPress={() => setView($, { selected: null })} /></Box>
      <Box flexDirection={isSplit ? 'row' : 'column'} gap={isSplit ? 3 : 1}>
        <Box flexDirection="column" gap={1} width={isSplit ? Math.floor(columns * 0.58) : '100%'} flexShrink={0}>
          {picture($, e, one, hero)}
          <Box flexDirection={columns < 56 ? 'column' : 'row'} justifyContent="space-between" gap={1}>
            <Box flexDirection="column" flexShrink={1}>
              <Text size="title" weight="semibold">{one.title}</Text>
              <Text dimColor>{one.artist}</Text>
            </Box>
            <Box gap={1} alignItems="center" flexShrink={0}>
              {heart($, e, prefs, one)}
              {isActive ? (
                <Button key="remove" label="Turn off" onPress={() => attempt($, () => removeWallpaper($))} />
              ) : (
                <Button key="apply" variant="primary" label="Use this wallpaper" onPress={() => attempt($, () => applyWallpaper($, one.id))} />
              )}
            </Box>
          </Box>
          {entry && (
            <Box flexDirection="column" gap={0.25}>
              {fact('Section', entry.category)}
              {fact('Source', entry.source, entry.sourceUrl)}
              {fact('Licence', entry.license, entry.licenseUrl)}
              <Text dimColor size="footnote">The original was scaled down and is redrawn here as characters.</Text>
            </Box>
          )}
          {own && (
            <Box flexDirection="column" gap={0.5}>
              {fact('From', own.fileName)}
              {fact('Kept as', `${own.width} × ${own.height}${own.frames > 1 ? `, ${own.frames} frames over ${(own.durationMs / 1000).toFixed(1)} s` : ', still'}`)}
              <Input key="rename" label="Name" value={own.title} submitLabel="Rename" onSubmit={text => void attempt($, async () => renameWallpaper($, own.id, text))} />
              {view.confirm === own.id ? (
                <Box gap={1}>
                  <Button key="delete" variant="primary" label="Yes, delete it" onPress={() => attempt($, () => deleteWallpaper($, own.id))} />
                  <Button key="keep" label="Keep it" onPress={() => setView($, { confirm: null })} />
                </Box>
              ) : (
                <Box><Button key="delete" plain dimColor label="Delete this wallpaper…" onPress={() => setView($, { confirm: own.id })} /></Box>
              )}
            </Box>
          )}
        </Box>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>{customise($, e, one, prefs, view)}</Box>
      </Box>
    </Box>
  )
}
