/** The Wallpaper button at the top right of the chat. The app has no slot there, so the backdrop draws it and hears its clicks. */

const WIDTH = 106
const HEIGHT = 28
const RIGHT = 22 // clear of the scrollbar
const TOP = 54 // clear of the title bar, which may lie over the backdrop

const BUTTON =
  '<style>.wb{--p:#2a2927;--l:#ffffff33;--t:#f4f1ea}@media(prefers-color-scheme:light){.wb{--p:#ffffff;--l:#00000026;--t:#2b2a28}}.wb text{font:500 12px system-ui,sans-serif;fill:var(--t)}</style>' +
  `<svg class="wb" x="100%" overflow="visible"><g transform="translate(${-WIDTH - RIGHT} ${TOP})">` +
  `<rect width="${WIDTH}" height="${HEIGHT}" rx="8" fill="var(--p)" stroke="var(--l)" opacity=".94"/>` +
  '<path d="M10 20l5.500-9 3.500 5.500 2-3 4 6.500z" fill="#d97757"/><circle cx="22" cy="10" r="1.600" fill="#d97757"/>' +
  '<text x="33" y="18.500">Wallpaper</text></g></svg>'

/** A scene with nothing but the button, for a chat that has no wallpaper. */
export const BARE = '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"></svg>'

export const withButton = (svg: string) => `${svg.slice(0, -'</svg>'.length)}${BUTTON}</svg>`

/**
 * Whether a click landed on the button. The app tells where only as a share of a
 * size it keeps to itself, so the corner counts, down to a window of 640 by 600.
 */
export const isOnButton = ({ x, y }: { x: number; y: number }) => x >= 0.8 && y <= 0.14
