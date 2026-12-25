import type { ClientModule } from 'claude-code'

type Props = { label: string; value: number; min: number; max: number; step: number; unit: string }
/** What the hand is doing: `shown` stands until the plugin answers with a value other than `from`. */
type State = { shown: number; from: number; isHeld: boolean } | null

/** A track that follows the pointer here, and tells the plugin once, on release. */
const Slider: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  const { label, value, min, max, step, unit } = props
  const { state } = surface
  const isStale = state != null && !state.isHeld && state.from !== value
  if (isStale) surface.setState(null)
  const shown = state && !isStale ? state.shown : value
  const width = Math.max(1, surface.columns)
  const snap = (raw: number) => Math.min(max, Math.max(min, min + Math.round((raw - min) / step) * step))
  const commit = (next: number) => {
    surface.setState({ shown: next, from: value, isHeld: false })
    if (next !== value) surface.post(next)
  }

  surface.onPointer(e => {
    if (e.type === 'enter' || e.type === 'leave' || (e.type === 'move' && !surface.state?.isHeld)) return
    if (e.button !== undefined && e.button !== 'left') return
    const at = snap(min + (((e.fine?.x ?? e.x + 0.5) - 0.5) / Math.max(1, width - 1)) * (max - min))
    if (e.type === 'up') commit(at)
    else surface.setState({ shown: at, from: value, isHeld: true })
  })
  surface.onKey(e => {
    const now = surface.state?.shown ?? shown
    if (e.key === 'left' || e.key === 'down') commit(snap(now - step))
    if (e.key === 'right' || e.key === 'up') commit(snap(now + step))
    if (e.key === 'home') commit(min)
    if (e.key === 'end') commit(max)
  })

  const share = (shown - min) / (max - min)
  return (
    <Box key="slider" flexDirection="column" width="100%">
      <Box justifyContent="space-between">
        <Text size="footnote">{label}</Text>
        <Text size="footnote" tabular dimColor>{`${shown}${unit}`}</Text>
      </Box>
      <Box height={1} width="100%" alignItems="center">
        <Box width="100%" height={0.25} backgroundColor="promptBorder">
          <Box width={`${Math.round(share * 100)}%`} height={0.25} backgroundColor="claude" />
        </Box>
        <Box position="absolute" top={0} left={0} width={`${Math.round(share * 100)}%`} height={1}>
          <Box position="absolute" top={0} right={share - 1}>
            <Text color="claude">●</Text>
          </Box>
        </Box>
      </Box>
    </Box>
  )
}

export default Slider
