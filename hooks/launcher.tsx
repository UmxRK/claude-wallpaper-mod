import type { ClientModule } from 'claude-code'

/** The Wallpaper button: two peaks, the mod's mark. A cell beside the prompt draws no Button, so it hears the pointer itself. */
const Launcher: ClientModule<{ isCompact: boolean }, { isHovered: boolean }> = ({ isCompact }, surface) => {
  const { Box, Text } = surface.elements
  const isHovered = surface.state?.isHovered ?? false
  surface.onPointer(e => {
    if (e.type === 'enter' || e.type === 'leave') surface.setState({ isHovered: e.type === 'enter' })
    if (e.type === 'down' && e.button === 'left') surface.post('toggle')
  })
  return (
    <Box gap={0.5} paddingX={0.75} borderStyle="round" borderColor={isHovered ? 'claude' : 'promptBorder'}>
      <Text color="claude">◢◣</Text>
      {!isCompact && <Text dimColor={!isHovered} size="footnote">Wallpaper</Text>}
    </Box>
  )
}

export default Launcher
