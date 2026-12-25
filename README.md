# Wallpaper for Claude Code Desktop

Living wallpapers behind your conversation, each picture drawn whole as ASCII art. It comes with 97 credited pictures, from Hokusai and Van Gogh to Webb's nebulae, KDE Plasma and open-source games, and it converts your own images, GIFs and videos.

![Four wallpapers behind a sample conversation](docs/preview.png)

*Drawn by the mod's renderer behind a mock conversation; it is not a screenshot of the app.*

## Install

**Sessions on your computer** (desktop app or terminal, macOS and Linux). Run this in a terminal; run it again to update:

```bash
mkdir -p ~/.claude/skills/wallpaper && curl -fsSL https://github.com/UmxRK/claude-wallpaper-mod/archive/HEAD.tar.gz | tar -xz --strip-components 1 -C ~/.claude/skills/wallpaper
```

To remove it, delete `~/.claude/skills/wallpaper`.

**Cloud sessions.** Download the repository as a zip, then in **Settings > Plugins** choose **Add > Upload plugin**. A cloud session does not always show what a mod draws.

**As a plugin**, where the `claude` command is installed:

```bash
claude plugin install wallpaper --marketplace UmxRK/claude-wallpaper-mod
```

Then start a new chat and send a first message. The button, your wallpaper and `/wallpaper` arrive with it: the app runs no mod on the empty New session screen. To see your wallpaper without asking Claude anything, send `/wallpaper` as the first message: the mod answers it, not the model. A chat that was already open picks the mod up when the app restarts.

To try a local copy instead, clone the repository and run `claude --plugin-dir <folder>`.

The mod uses Claude Code's supported mod API and changes nothing in the app itself. It was built against Claude Code 2.1.358.

## Use

Click **Wallpaper** at the top right of the chat, or type a command:

| Command | What it does |
| --- | --- |
| `/wallpaper` | Opens the menu |
| `/wallpaper library` | Opens the full-window library |
| `/wallpaper add <file>` | Converts a file and applies it |
| `/wallpaper off` | Removes the wallpaper, keeping its settings |

- **Current.** The wallpaper that is on, one-press styles (Subtle, Balanced, Vivid), every setting, and your favourites and recent ones. *Surprise me* picks one for you.
- **Browse all.** The whole library inside the small menu: sections, search, sorting, favourites, and each picture's artist, source and licence. It also opens in a large window.
- **Settings.** The blur behind the text (the whole column, just the text, or none), light or dark, animation, and where the button is.

Everything you set is kept across restarts and shared by all your chats. An open chat on the same computer takes over a change within a few seconds.

## Your own pictures and videos

| File | Needs |
| --- | --- |
| PNG, GIF | Nothing |
| JPEG, WebP, HEIC, … | The system's converter: `sips` on macOS, .NET on Windows (common formats only), ImageMagick on Linux; or ffmpeg |
| Video | [ffmpeg](https://ffmpeg.org/download.html) |

Conversion runs on the machine the session runs on, and nothing is uploaded. A clip becomes at most 16 frames from its first 2 to 16 seconds. The mod keeps its own small copy, so the original can move or go.

## Limits

- **The button is part of the backdrop.** The app has no slot for a mod in its title bar, so the mod draws the button at the top right of the chat and listens for clicks there. A message that lies over it covers it: scroll, or type `/wallpaper`. *Settings* can move it beside the message box.
- **The app tells a mod how wide the chat is, not where it starts.** The mod works that out from the width left over, so a chat list dragged wider than about 300 pixels, or a very narrow panel on the right, can put the art off centre.
- **Just the text** puts a soft patch behind each paragraph. The app lets a mod blur nothing smaller, and no shape that follows the letters.
- **Cloud sessions run no live elements**, so settings use − and + instead of sliders. Settings and imported wallpapers last as long as that session's machine.
- **One theme at a time.** The button needs the chat's backdrop, so another mod's theme and this one do not show together. With no wallpaper and the button elsewhere or hidden, this mod sets none.
- **The app draws the frames.** It owns the opening animation and width of the menu and the exact size of the library window.
- Wallpapers show in the desktop and mobile apps. In the terminal and VS Code the menu works, but nothing is drawn behind the chat.
- With *Light or dark* on *Follow the app*, a scene carries both versions and is drawn on a coarser grid. Choosing one gives finer art.
- If your system asks for less motion, the app stops the animation.

## How it works

The whole picture is sampled on a grid of character cells and fitted into the chat, between the chat list and any panel on the right; past its edges, their colours run on, under those panels too. Opening or closing one fits it again. *Zoom* crops it only if you ask. Levels are balanced, cells are ranked, and only the share that *density* allows is drawn, dithered so that shading fades into empty space. Edges become strokes that follow their direction. A soft wash of the picture's colours lies beneath. The result is one SVG, always under the app's size limit, animated by CSS alone: no script runs while you work, and each animation changes the screen only a few times a second.

Measured with software rendering at 1600 × 1000 in headless Chromium, so without a GPU: about 2% of one core when still, 12% with shimmer, 18% with drift and 14% with a playing clip. Drawing a still scene takes about 60 ms, and only happens when something changes. The mod keeps one decoded picture, one scene and 48 previews in memory.

| Path | Holds |
| --- | --- |
| `hooks/register.tsx` | What the mod hooks: start, command, button, backdrop, panes |
| `hooks/engine/` | The renderer, and PNG, GIF and PPM decoders |
| `hooks/actions.ts`, `store.ts`, `settings.ts` | What the controls do, what is kept, and every range and default |
| `hooks/corner.ts` | The button at the top right |
| `hooks/import.ts` | File dialog, conversion and its fallbacks |
| `hooks/sidebar.tsx`, `catalogue.tsx`, `controls.tsx` | The interface |
| `library/` | `catalogue.json`, the pictures and their credits |

## Develop

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

```bash
node --test tests/library.test.mjs
```

### Add a wallpaper to the library

1. Add an entry to `library/catalogue.json` with its artist, source and licence. The licence must allow changes and redistribution. A new `category` makes a new section.
2. Run `node tools/build-library.mjs` (Node 20.11+ and ffmpeg). It downloads the picture, writes `library/art/<id>.png` and updates `library/ATTRIBUTION.md`.
3. Run the library test.

## Licence

The code is [MIT](LICENSE). Each picture keeps the licence of its original: see [library/ATTRIBUTION.md](library/ATTRIBUTION.md).
