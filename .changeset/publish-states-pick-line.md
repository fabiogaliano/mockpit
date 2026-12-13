---
"mockpit": minor
---

For agents: `publish` takes `states`, one alternative drawn in several states in one call (`states: {"Empty": "<main>…</main>", "Filled": "<main>…</main>"}` over MCP and HTTP, `--states "Empty=empty.html" --states "Filled=filled.html"` on the CLI). The states are written in the order given, the result lists each entry under `posts`, and the link opens the first.

A pick among an idea's alternatives reads "Pick sheet" in the Send list and in the reply's `lines`, not "Use sheet". The verdict is still `use`.

On a phone, an alternative's chip shows a dot while its pick waits for Send and a check once a Send decided it, as its row does on a desktop, and a hold offers Pick and Not this.

Fixed: in Focus's All view a frame with no still drew blank, and a row's ✕ never showed on hover.
