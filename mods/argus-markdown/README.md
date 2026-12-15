# Argus Markdown preview

Cmd-click (Ctrl-click off macOS) a Markdown file in a terminal to read it rendered, in a pane beside that terminal. Made for the plans and reports that agents write.

- A local path that ends in `.md` or `.markdown` opens a preview pane to the right of the clicked terminal. The pane header shows the file name.
- Each tab has one preview pane. A later click in the same tab shows the new file in that pane and focuses it.
- The pane reads the file again when it changes, so a plan that an agent still writes stays current. This also works for a file under a symbolic link, such as `/tmp` on macOS.
- An open button at the top right opens the file in the app that the system sets for Markdown files (`open` on macOS, `xdg-open` on Linux). When that fails, an error toast shows why. Other platforms have no open button.
- A copy button beside it copies the file's raw Markdown. It shows a check for a moment after a copy.
- Mermaid diagrams: when `mmdc` is installed (`npm install -g @mermaid-js/mermaid-cli`), each ```` ```mermaid ```` block draws as a picture, in Mermaid's dark or default theme to match Herdr's, and again after a theme switch. The mod finds `mmdc` on the PATH, in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` and `/home/linuxbrew/.linuxbrew/bin`, and in the global folders of volta, nvm, fnm, asdf, mise, nodenv, pnpm and bun, `~/.npm-global`, `~/.npm-packages` and n (the newest Node version first). The shims of asdf, mise and nodenv are skipped, because a shim needs the version of its own folder. Without `mmdc`, the blocks stay code blocks; an `mmdc` installed while a preview is open is found within a couple of minutes. A diagram that Mermaid cannot draw shows its code and "Could not draw this diagram". Drawn diagrams are kept in `argus-cache/markdown/` in Herdr's app folder, so a reload draws only the diagrams that changed. Drawings not used for 30 days are deleted, and the Markdown copy that `mmdc` reads is removed after each drawing. A diagram that failed is tried again on the next reload or theme switch. Only a ```` ```mermaid ```` fence at the start of a line becomes a picture; an indented one, as in a list item, stays a code block. Link definitions (`[label]: url`) work across diagrams. `mmdc` starts a headless Chrome, so the first drawing of a diagram takes a moment.
- Links in the document: `http` and `https` links open in the browser. A link to another Markdown file, relative to the shown file or absolute, shows that file in the same pane. Other links do nothing.
- A file that does not exist yet shows "File not found" and appears when it is written. A file over 1 MiB shows "File too large to preview (over 1 MiB)".
- Files in a space on another machine are not supported: those clicks go to Herdr's usual opener.
- A `:line` part, as in `plan.md:12`, is ignored: the preview shows the file from the top.
- Turn it off in Argus Settings, in the Mods tab (`mods.disabled` in `argus.json`). While it is off, a click opens the file as before.

The Argus layout lists the mod in its `link_handlers`, so `node scripts/build-layout.mjs` keeps it after a rebuild.
