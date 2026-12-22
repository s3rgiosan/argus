# File preview

Cmd-click (Ctrl-click off macOS) a file in a terminal, or click a Markdown or HTML file in Herdr's Files panel, to read it in a pane. Made for the plans, reports, drafts and logs that agents write.

<img src="../../screenshots/preview.png" alt="Preview pane with a rendered Markdown plan" width="320">

## What the pane shows

| File | How it shows |
|---|---|
| `.md`, `.markdown`, `.mdx` | Rendered Markdown. JSX in an `.mdx` file shows as raw tags. |
| `.html`, `.htm` | Rich text, with a code button for the page's source. |
| `.txt`, `.log`, `.json`, `.yaml`, `.yml`, `.csv`, `.tsv` | Read-only code view. |

- HTML (`.html`, `.htm`) renders as rich text: headings, paragraphs, lists, links, tables, code, quotes and preformatted blocks. Herdr draws no CSS and no images, and leaves out the text of `<style>` and `<script>`. Bold and italic show as plain text, and a page's `<title>` shows as a line at the top. A full web page looks plain; the open button shows it in the browser. A code button switches to the page's source, and an eye button switches back.
- Text and data files (`.txt`, `.log`, `.json`, `.yaml`, `.yml`, `.csv`, `.tsv`) show in a read-only code view with line numbers and the syntax colors of Herdr's Files panel. Long lines do not wrap.
- The pane reads the file again when it changes, so a plan that an agent still writes, or a log that grows, stays current. This also works for a file under a symbolic link, such as `/tmp` on macOS.
- An open button at the top right opens the file in the app that the system sets for its type (`open` on macOS, `xdg-open` on Linux). When that fails, an error toast shows why. Other platforms have no open button.
- A copy button beside it copies the file's raw text. It shows a check for a moment after a copy.
- Links in Markdown and HTML: `http` and `https` links open in the browser. A link to another file the preview shows, relative to the shown file or absolute, shows that file in the same pane. Other links do nothing.
- A file that does not exist yet shows "File not found" and appears when it is written. A file over 1 MiB shows "File too large to preview (over 1 MiB)".

## Open a file

- A local path with one of these extensions opens a preview pane to the right of the clicked terminal. The pane header shows the file name.
- A click on a local Markdown or HTML file in the Files panel opens it in the same preview pane, in the focused tab. A new preview pane opens to the right of the focused pane, or of the tab's first pane when no pane has the focus. The focus stays on the pane or terminal that had it, so the Files panel keeps showing the same folder. When another pane of the tab is zoomed, the click ends the zoom so that the preview shows. A zoomed preview pane stays zoomed. Other files show in the Files panel as before. This needs the Argus layout: `node scripts/build-layout.mjs` makes `argus-files`, a copy of Herdr's Files panel with this one change, and makes it again from Herdr's files on every run. When Herdr's Files panel changes so that the change no longer fits, the build prints a warning and the layout uses Herdr's own panel.
- Each tab has one preview pane. A later click in the same tab shows the new file in that pane. A Cmd-click in a terminal also moves the focus to the pane; a click in the Files panel does not.
- A `:line` part, as in `plan.md:12`, is ignored: the preview shows the file from the top.
- Files in a space on another machine are not supported: those clicks go to Herdr's usual opener, and the Files panel shows them as text.

## Mermaid diagrams

With `mmdc` installed (`npm install -g @mermaid-js/mermaid-cli`), each ```` ```mermaid ```` block draws as a picture. Without it, the blocks stay code blocks.

- Diagrams use Mermaid's dark or default theme to match Herdr's, and draw again after a theme switch.
- `mmdc` starts a headless Chrome, so the first drawing of a diagram takes a moment.
- Only a ```` ```mermaid ```` fence at the start of a line becomes a picture; an indented one, as in a list item, stays a code block. Link definitions (`[label]: url`) work across diagrams.
- A diagram that Mermaid cannot draw shows its code and "Could not draw this diagram". It is tried again on the next reload or theme switch.
- The mod finds `mmdc` on the PATH, in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` and `/home/linuxbrew/.linuxbrew/bin`, and in the global folders of volta, nvm, fnm, asdf, mise, nodenv, pnpm and bun, `~/.npm-global`, `~/.npm-packages` and n (the newest Node version first). The shims of asdf, mise and nodenv are skipped, because a shim needs the version of its own folder. An `mmdc` installed while a preview is open is found within a couple of minutes.
- Drawn diagrams are kept in `argus-cache/markdown/` in Herdr's app folder, so a reload draws only the diagrams that changed. Drawings not used for 30 days are deleted, and the Markdown copy that `mmdc` reads is removed after each drawing.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-preview"` to `mods.disabled` in `argus.json`. Off, a click opens the file as before, in a terminal and in the Files panel.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-preview
node scripts/build-layout.mjs
```

The Argus layout lists the mod in its `link_handlers`, so `node scripts/build-layout.mjs` keeps it after a rebuild.
