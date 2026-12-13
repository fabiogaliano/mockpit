---
"mockpit": minor
---

Choosing is one path. On an idea with several alternatives, an alternative is one thing across every state that has its name: the circle at the end of its row picks it in all of them, the ✕ beside it takes it out of all of them, and the pick waits for Send, which decides it. Send's list says the pick first, then the answers and comments. Such an idea no longer has a Use button, a star or a bookmark on an alternative; "Decided: …" stands where Use was. Use stays on a Set and where there is nothing to pick between, and Main, Bookmark and Delete stay on a Sheet's cells. Pick one | Keep all moved from the bar to the design's ⋯.

Focus has a third view, All, beside One and Sheet: every alternative down, every state across, so a story reads left to right. A frame that draws what an earlier alternative draws in that state is dimmed and says which, in All and in the panel's list.

A question shows the answers the agent gave it. A state's other alternatives are no longer added to it ("Not in the agent's question"), and publish no longer returns `suggestedAsk`. A design-wide question that names `states` waits on those states, not over every one.

For agents: `edit --states "First,Second"` (MCP and HTTP `states`) puts a design's states in the order the user meets them; `move --archive` and `--restore` with no `--state` take an alternative in every state it has; after a flow idea is used, say where its steps now live with `say` instead of asking a `placement` question. A pick arrives as before, a `use` verdict with `picks`, now one alternative state by state.
