// The setup help. The live view itself is `view.mjs`, a program that the toolbar
// opens in a terminal pane beside the agent.

import { View } from "gpui-kit";
import { appHome, checking, closeOverlay, notify, props, readTextFile, setShared, shared, theme, watchFolder } from "herdr";
import { createModSwitch, offToast } from "./mod-switch.js";
import { frame, header, markdown, scrollArea } from "./ui.js";
import { openInBrowser } from "./pane.js";

const HELP = `An agent's Playwright browser opens in a pane beside the agent. Playwright shares a browser only when its MCP server starts with \`--bind\`:

\`\`\`json
"args": ["@playwright/mcp@latest", "--headless", "--bind"]
\`\`\`

Add it in each Claude Code account, then restart the agents.

With \`--bind\`, any program that runs as you can connect to the agent's browser, not only Argus.`;

export default class BrowserSetup extends View {
  init(_props, cx) {
    this.modSwitch = createModSwitch("argus-browser", { appHome, readTextFile, watchFolder, shared, setShared, checking });
    if (checking()) return;
    const overlay = props()?.overlay;
    this.modSwitch.follow(cx, {
      list: () => {
        if (!this.modSwitch.off || !overlay) return;
        notify(offToast("Browser"));
        closeOverlay(overlay);
      },
    });
  }

  close() {
    this.modSwitch?.stop();
  }

  render() {
    const t = theme();
    const body = frame(t, "argus-browser");
    if (this.modSwitch.off) return body;
    return body
      .child(header(t, "Agent browser"))
      .child(scrollArea("argus-browser-scroll", [markdown(t, "argus-browser-help", HELP, (url, cx) => openInBrowser(cx, url))], { padding: 16 }));
  }
}
