# Wallpaper for Claude Code Desktop

Living wallpapers behind your conversation, drawn as sparse, atmospheric character art. It comes with 97 credited pictures, from Hokusai and Van Gogh to Webb's nebulae, KDE Plasma and open-source games, and it converts your own images, GIFs and videos.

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

Then start a new session and send a first message. The button and `/wallpaper` arrive with the session, so the empty New session screen shows neither.

To try a local copy instead, clone the repository and run `claude --plugin-dir <folder>`.

The mod uses Claude Code's supported mod API and changes nothing in the app itself. It was built against Claude Code 2.1.358.

## Use

Press **◢◣ Wallpaper** beside the message box, or type a command:

| Command | What it does |
| --- | --- |
| `/wallpaper` | Opens the sidebar |
| `/wallpaper library` | Opens the full-window library |
| `/wallpaper add <file>` | Converts a file and applies it |
| `/wallpaper off` | Removes the wallpaper, keeping its settings |

- **Sidebar.** Add your own, a live preview of the current wallpaper, its settings, and your favourites and recent ones.
- **Library.** Sections, search, sorting, favourites, previews, and each picture's artist, source and licence.
- **Settings for each wallpaper.** Look (opacity, brightness, contrast, glow, a quiet centre behind the text), colour, characters (style, density, detail, resolution), layout, and motion. Reset a group or everything.
- **Appearance.** Frosted glass, blur, panel opacity and tint, sidebar background, light or dark, animation, and whether the button shows.

Everything you set is kept across restarts and shared by your sessions.

## Your own pictures and videos

| File | Needs |
| --- | --- |
| PNG, GIF | Nothing |
| JPEG, WebP, HEIC, … | The system's converter: `sips` on macOS, .NET on Windows (common formats only), ImageMagick on Linux; or ffmpeg |
| Video | [ffmpeg](https://ffmpeg.org/download.html) |

Conversion runs on the machine the session runs on, and nothing is uploaded. A clip becomes at most 16 frames from its first 2 to 16 seconds. The mod keeps its own small copy, so the original can move or go.

## Limits

- **The button is not in the app's title-bar toolbar.** The mod API has no slot there, and lets nothing float higher than 14 rows above the message box, so the button stands to the right of that box. A window too narrow to leave room there shows no button; `/wallpaper` always works.
- **Cloud sessions run no live elements.** There the button stands just above the message box, and settings use − and + instead of sliders. Settings and imported wallpapers last as long as that session's machine.
- **The app draws the frames.** It owns the opening animation of the sidebar and the exact size of the library window.
- Wallpapers show in the desktop and mobile apps. In the terminal and VS Code the sidebar and settings work, but nothing is drawn behind the chat.
- With *Light or dark* on *Follow the app*, a scene carries both versions and is drawn on a coarser grid. Choosing one gives finer art.
- If your system asks for less motion, the app stops the animation.

## How it works

A picture is sampled on a grid of character cells. Levels are balanced, cells are ranked, and only the share that *density* allows is drawn, dithered so that shading fades into empty space. Edges become strokes that follow their direction. A soft wash of the picture's colours lies beneath. The result is one SVG, always under the app's size limit, animated by CSS alone: no script runs while you work, and each animation changes the screen only a few times a second.

Measured with software rendering at 1600 × 1000 in headless Chromium, so without a GPU: about 1% of one core when still, 8% with shimmer, 12% with drift and 11% with a playing clip. Drawing a still scene takes about 60 ms, and only happens when something changes. The mod keeps one decoded picture, one scene and 48 previews in memory.

| Path | Holds |
| --- | --- |
| `hooks/register.tsx` | What the mod hooks: start, command, button, backdrop, panes |
| `hooks/engine/` | The renderer, and PNG, GIF and PPM decoders |
| `hooks/actions.ts`, `store.ts`, `settings.ts` | What the controls do, what is kept, and every range and default |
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
