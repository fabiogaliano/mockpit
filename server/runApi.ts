// The typed surface a `run` script sees, as text. One source for the MCP `run`
// tool description, the scripts guide topic and `mockpit run --help`, so the
// tiers cannot describe different APIs. Hand-shaped rather than generated from
// mcpSpec: a generator repeats Surface per tool and the run-level params on
// every function, roughly tripling the size. Every host function named here
// must exist, and vice versa.

export const RUN_API = `// The body of an async function, in plain JavaScript (no TypeScript syntax).
// \`await mockpit.*\`, \`return\` a JSON value, print() adds an output line.
// No network, timers, imports or process. Session, project and agent are fixed
// for the run; pass the returned session to the next run.
type Ref = { design: string; state?: string; alternative?: string; variant?: string };
type Knobs = Record<string, unknown>; // path → [default,min,max,step] | boolean | {type:"select",options} | "#hex"
type Surface =
  | { kind: "html"; html: string; kits?: string[] }
  | { kind: "markdown"; markdown: string }
  | { kind: "diff"; patch?: string; files?: { filename: string; before: string; after: string }[]; layout?: "unified" | "split" }
  | { kind: "image"; assetId: string; alt?: string; caption?: string }
  | { kind: "terminal"; text: string; cols?: number; title?: string }
  | { kind: "mermaid"; mermaid: string }
  | { kind: "json"; data: unknown; title?: string }
  | { kind: "code"; code: string; language?: string; lineStart?: number };
type Ask = {
  id?: string; text: string; scope?: "design" | "state" | "part"; state?: string; part?: string; multi?: boolean;
  options: { id?: string; label: string; alternative?: string; set?: Knobs; palette?: string; recommended?: boolean }[];
};
type Written = {
  post?: { state: string | null; alternative: string; version: number }; planned?: true; url: string;
  parts?: { state: string | null; parts: { name: string }[] }[];
  partChanges?: { vanished: string[]; renamed: { from: string; to: string }[] };
  nudges?: string[]; suggestedSwapAsks?: Ask[]; // send with ask when nudged
};
type Feedback = {
  design: string | null;
  // lines: the Send as the user read it. verdict use: put its picks in the code.
  reply: null | { lines: string[]; asks: { ask: string; chosen: { id: string; label: string; other?: true }[]; comment?: string }[]; borrowed: Record<string, string>; tunedOn?: Record<string, Knobs>; tuned: Knobs; comments: { part: string | null; text: string }[]; requests?: { kind: "more" | "update" | "revise" | "state" | "draw" }[]; verdict?: { kind: "use" | "revise"; state: string | null; alternative: string; version?: number; picks?: { state: string | null; alternative: string; version: number; main?: true; look?: string; values?: Knobs; tuned?: Knobs }[] } };
  messages: { text: string; state: string | null; alternative: string | null }[];
  inUse: { state: string | null; alternative: string; version: number }[]; archived: { state: string | null; alternative: string }[];
  system?: { rev: number; changes: string[] };
  followUps?: Record<string, unknown>;
};
type Pending = { design: string; archived?: true; viewerOpen: boolean; draft: null | { answered: number; of: number; comments: number; requests?: number; touchedAt: string }; followUps?: Record<string, unknown> };
declare const mockpit: {
  guide(topic?: "system" | "knobs" | "asks" | "surfaces" | "html" | "feedback" | "http" | "scripts"): Promise<string>;
  /** Read first: decisionLog is what the user already settled; it stands unless they say otherwise.
   * No design: every design, the flows, plus pending; opts.area: one area. With one: its spec, states, alternatives, asks, parts, knobs, looks, marks (the user's picks).
   * opts.decisions: only the whole list, when a read cut it. */
  read(design?: string, opts?: { body?: boolean; history?: boolean; decisions?: boolean; area?: string }): Promise<unknown>;
  /** Creates or versions (design, state, alternative). One of: html; surfaces, the full ordered list
   * ({id} alone keeps that surface, a missing id is removed); parts {"name"|"name#key": outer html};
   * swaps {"part#swap": outer html}, replacing or adding one swap of a part.
   * states {state: html}: the alternative in each of those states, in one call.
   * None of them, with kind screen or component: plans it, for a later publish to draw.
   * looks alone: named knob values, no new version. sheet: an idea's link opens on that knob's Sheet. */
  publish(v: Ref & { title?: string; kind?: "screen" | "component" | "idea"; area?: string; group?: string; variants?: boolean; for?: string; becomes?: string; source?: string; html?: string; states?: Record<string, string>; poster?: string; surfaces?: (Surface | { id: string })[]; parts?: Record<string, string>; swaps?: Record<string, string>; knobs?: Knobs; alternativeKnobs?: Knobs; looks?: Record<string, Knobs>; sheet?: string; from?: number; prompt?: string; description?: string; widths?: number[]; flow?: string; step?: number }): Promise<Written>;
  ask(design: string, asks: Ask[]): Promise<{ asks: { id: string; text: string }[]; url: string; nudges?: string[] }>;
  /** Never waits: what the user sent since you last heard, and what they are doing now. */
  feedback(): Promise<{ feedback: Feedback[]; pending: Pending[] }>;
  say(v: Ref, message: string): Promise<void>;
  /** to or toState moves alternatives there; archive hides them; restore brings them back. */
  move(v: Ref & { alternatives?: string[]; variants?: string[]; to?: string; toState?: string; archive?: boolean; restore?: boolean }): Promise<{ alternatives: { state: string | null; alternative: string; status: string }[]; skipped: { alternative: string; why: string }[]; url: string }>;
  /** No new version; "" clears. Without design, rename, areas or description (with area: its) edit the project.
   * purpose, behaviour: the spec; not applied over the user's own edit (spec.*.applied). */
  edit(v: { design?: string; slug?: string; title?: string; kind?: string; area?: string; group?: string; variants?: boolean; for?: string; becomes?: string; source?: string; firstState?: string; states?: string[]; purpose?: string; behaviour?: { text: string; state?: string; part?: string }[]; rename?: string; areas?: string[]; description?: string }): Promise<{ url: string; spec?: unknown }>;
  /** The project's system: sheet, tokens, scales, palettes, project knobs. No argument reads it;
   * each key replaces its part (tokens, scales, palettes upsert by name). Applies to every design at once. */
  system(v?: { sheet?: string; classes?: { name: string; note: string }[]; fonts?: { family: string; href?: string }[]; tokens?: unknown[]; scales?: unknown[]; roles?: { name: string; note: string }[]; palettes?: unknown[]; pairs?: [string, string, number][]; as?: Record<string, string>; knobs?: Knobs; remove?: { tokens?: string[]; palettes?: string[]; scales?: string[] }; restore?: number }): Promise<{ rev: number; changed?: string[]; kept?: string[]; checks: string[]; url: string }>;
  export(v: Ref): Promise<{ states: { state: string | null; alternative: string; version: number; html: string; allSwaps?: string }[]; reply: unknown }>;
  /** Without design: the project's system for code. css holds the default palette on :root and kept ones by [data-palette]. */
  export(v: {}): Promise<{ rev: number; sheet: string; css: string; tokens: unknown; knobs: Record<string, unknown>; additions: { knob: string; value: string; style: string }[]; components: { slug: string; purpose: string; source: string | null }[] }>;
  /** data: base64 bytes. Use id as an image surface's assetId. */
  upload(data: string, opts: { contentType: string; filename?: string; kind?: "image" | "file" }): Promise<{ id: string; url: string }>;
};
declare function print(...values: unknown[]): void;`;

// The host functions a script can reach, by the dotted name the calls log uses.
export const RUN_FUNCTIONS = [
  "guide",
  "read",
  "publish",
  "ask",
  "feedback",
  "say",
  "move",
  "edit",
  "system",
  "export",
  "upload",
] as const;
export type RunFunction = (typeof RUN_FUNCTIONS)[number];

export const RUN_EXAMPLE = `const html = (tone) => \`<section data-part="hero" class="\${tone}"><h1>Writer</h1></section>\`;
await mockpit.publish({ design: "writer", alternative: "calm", html: html("calm") });
const { url } = await mockpit.publish({ design: "writer", alternative: "bold", html: html("bold") });
// The user compares and picks without a question. Say where to look and end the turn;
// a later run reads mockpit.feedback().
return url;`;

export const RUN_DESCRIPTION =
  "Run a script against mockpit, which shows design work to the user (project > design > state > " +
  "alternative > version). Publish every alternative in one call; nothing waits for the user. Returns " +
  "value, prints, calls (every host call in order: which writes landed), error {kind, message, " +
  "line} and feedback (every batch received, even if the script failed). Read mockpit.guide() " +
  "before the first html.\n\n" +
  `\`\`\`ts\n${RUN_API}\n\`\`\`\n\nExample:\n\`\`\`js\n${RUN_EXAMPLE}\n\`\`\``;

export const RUN_INSTRUCTIONS =
  "Mockpit shows design work to the user. Call run with a JavaScript body that uses the " +
  "mockpit API in its description: publish what varies as alternatives or a choice knob, then end " +
  "your turn; ask only when a choice blocks your next step. When the user says they sent, run " +
  "mockpit.feedback(). Feedback is delivered once; read the run's feedback field.";
