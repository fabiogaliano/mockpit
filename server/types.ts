// Shared data model — no runtime imports, safe for any platform.

import type { System, SystemRevisionHead } from "./system.ts";
import type { Mode } from "./themes.ts";

export interface Session {
  id: string;
  agent: string;
  title: string | null;
  cwd: string | null;
  createdAt: string;
  lastActiveAt: string;
  // Highest comment seq already delivered to the agent — lets responses to
  // agent writes piggyback comments the agent has not seen yet.
  agentSeq: number;
  // The repo this session's agent is working in. Resolved once at session
  // create; null when neither a project nor a cwd was given.
  project: string | null;
  // When the agent last called with this session; null on rows from before it
  // was tracked. Unlike lastActiveAt, the user's Sends and comments never bump
  // it, so it tells a quiet agent apart from a busy thread (orphaned replies).
  agentActiveAt: string | null;
  // Whether the harness gave a conversation key: a keyed session can come back
  // (a resumed conversation reclaims it), a keyless one never does.
  keyed: boolean;
}

// A post is an ordered list of surfaces. Each surface declares its own kind;
// the post itself is kind-agnostic. An `html` surface is arbitrary agent
// markup rendered in an opaque-origin iframe. Rich text/code kinds are structured
// data rendered into sandboxed documents; image/json stay as data rendered
// natively by the trusted viewer. A diagram-with-its-diff is `[html, diff]`.
// The canonical, ordered list of every surface kind — the single source of
// truth. `SurfaceKind` derives from it, and the MCP tool schemas (mcpSpec.ts)
// build their `kind` enums from it, so a kind can't be added to the model
// without the MCP tier advertising it too (the gap that left `json`/`code`
// publishable over CLI/REST but invisible to MCP). The per-kind FIELD schemas
// in postSurfaces.ts and mcpSpec.ts are still hand-written: a kind added here
// needs its fields in both, or one half silently falls behind.
export const SURFACE_KINDS = [
  "html",
  "diff",
  "image",
  "markdown",
  "terminal",
  "mermaid",
  "json",
  "code",
] as const;
export type SurfaceKind = (typeof SURFACE_KINDS)[number];

export type SurfaceContentField =
  | "html"
  | "markdown"
  | "mermaid"
  | "patch"
  | "text"
  | "data"
  | "code";

export interface SurfaceKindMetadata {
  // Primary inline content slot used by content-only edits and feed previews.
  // Kinds without one are either by-reference assets or structured timelines.
  contentField?: SurfaceContentField;
  // Kinds served as opaque-origin HTML documents from /s/:id?surface=N.
  sandboxed: boolean;
  // Stable iframe selector hook for sandboxed kinds that need kind-specific CSS.
  frameClass?: string;
}

export const SURFACE_KIND_METADATA = {
  html: { contentField: "html", sandboxed: true },
  diff: { contentField: "patch", sandboxed: true, frameClass: "diffframe" },
  image: { sandboxed: false },
  markdown: { contentField: "markdown", sandboxed: true, frameClass: "mdframe" },
  terminal: { contentField: "text", sandboxed: true, frameClass: "termframe" },
  mermaid: { contentField: "mermaid", sandboxed: true, frameClass: "mermaidframe" },
  json: { contentField: "data", sandboxed: false },
  code: { contentField: "code", sandboxed: true, frameClass: "codeframe" },
} as const satisfies Record<SurfaceKind, SurfaceKindMetadata>;

export const SURFACE_KIND_LIST = SURFACE_KINDS.join(", ");
export const SANDBOXED_SURFACE_KINDS = SURFACE_KINDS.filter(
  (kind) => SURFACE_KIND_METADATA[kind].sandboxed,
);
export const NATIVE_SURFACE_KINDS = SURFACE_KINDS.filter(
  (kind) => !SURFACE_KIND_METADATA[kind].sandboxed,
);
export const SURFACE_CONTENT_FIELDS = Object.fromEntries(
  SURFACE_KINDS.flatMap((kind) => {
    const meta = SURFACE_KIND_METADATA[kind];
    const field = "contentField" in meta ? meta.contentField : undefined;
    return field ? [[kind, field]] : [];
  }),
) as Partial<Record<SurfaceKind, SurfaceContentField>>;
export const SURFACE_FRAME_CLASSES = Object.fromEntries(
  SURFACE_KINDS.flatMap((kind) => {
    const meta = SURFACE_KIND_METADATA[kind];
    const frameClass = "frameClass" in meta ? meta.frameClass : undefined;
    return frameClass ? [[kind, frameClass]] : [];
  }),
) as Partial<Record<SurfaceKind, string>>;

export function isSurfaceKind(kind: unknown): kind is SurfaceKind {
  return typeof kind === "string" && Object.hasOwn(SURFACE_KIND_METADATA, kind);
}

export function isSandboxedSurfaceKind(kind: unknown): kind is SurfaceKind {
  return isSurfaceKind(kind) && SURFACE_KIND_METADATA[kind].sandboxed;
}

export interface HtmlSurface {
  kind: "html";
  html: string;
  // Opt-in style/behavior bundles (see kits.ts). The sandbox doc gets each
  // listed kit's CSS/JS injected after the base kit; omit for plain html.
  kits?: string[];
  // An uploaded still of this page, by asset id. The Board and the covers show it
  // instead of running the page; Focus always runs the page.
  poster?: string;
  // Set on a still mockpit took itself: the mode the page was in. Overviews in the other
  // mode run the page instead. An agent's own poster names none and always shows.
  posterMode?: Mode;
  // With posterMode: the project system's revision it was taken under. Under any
  // other the page runs instead (absent: taken before systems, good through rev 1).
  posterSystem?: number;
  posterKnobs?: string;
}

// A markdown surface is prose — explanations, plans, tradeoff write-ups. The
// server renders it to HTML with raw HTML escaped, then serves that HTML as a
// sandboxed rich surface document. Agents wanting live markup use an html surface
// instead.
export interface MarkdownSurface {
  kind: "markdown";
  markdown: string;
}

// A mermaid surface is diagram source (flowchart, sequence, ERD, gantt, …).
// Mermaid needs a DOM, so /s/:id serves a sandboxed self-rendering document that
// loads mermaid from the CDN allowlist. Agents wanting hand-drawn vector art use
// an html surface with inline <svg> instead.
export interface MermaidSurface {
  kind: "mermaid";
  mermaid: string;
}

export interface DiffFile {
  filename: string;
  before: string;
  after: string;
  // Shiki language id; inferred from the filename when omitted.
  language?: string;
}

export interface DiffSurface {
  kind: "diff";
  // A unified/git patch (may span multiple files) and/or explicit before/after
  // file pairs. At least one must be present; the viewer prefers `patch`.
  patch?: string;
  files?: DiffFile[];
  layout?: "unified" | "split";
}

// An image surface references an uploaded asset by id; the trusted viewer renders
// it as a plain <img> in its own chrome (no iframe). Agents can also embed the
// asset's URL inside an html surface instead — both paths resolve to /a/:id.
export interface ImageSurface {
  kind: "image";
  assetId: string;
  alt?: string;
  caption?: string;
}

// A terminal surface renders monospace terminal output the viewer styles as a
// terminal window. `text` travels inline (like html) — raw output that may
// carry ANSI SGR escapes (colors/bold/italic); the viewer converts those to
// styled spans and HTML-escapes everything else. `cols` is an optional render
// width hint; `title` labels the window chrome. The renderer is intentionally
// SGR-only for now (cursor-addressing TUIs aren't resolved) — the wire shape
// is renderer-agnostic so a full VT emulator can replace it later.
export interface TerminalSurface {
  kind: "terminal";
  text: string;
  cols?: number;
  title?: string;
}

// A json surface is a pre-parsed JSON value the trusted viewer renders as a
// collapsible tree (objects/arrays expand and collapse; primitives show inline).
// Like image it is DATA, not markup: the viewer renders it with Solid
// text nodes, which escape by construction — so agent-authored JSON can never
// execute in the trusted viewer origin, and no sandboxed iframe is needed.
// `data` is `unknown` (any JSON value, including null); the wire body already
// parsed it, so the viewer never needs to JSON.parse.
export interface JsonSurface {
  kind: "json";
  data: unknown;
}

// A code surface is source code the trusted viewer highlights with shiki (the
// same highlighter MarkdownPart uses for fenced code blocks) and renders in a
// sandboxed iframe. Like markdown/mermaid it is DATA, not markup: the viewer
// produces the HTML string via shiki, then SandboxedPart parses it inside an
// opaque-origin iframe. `language` is a shiki lang id (ts, js, python, rust,
// go, ...); omit or use "text" for plain monospace. `title` is an optional
// label (e.g. a filename) shown above the code.
export interface CodeSurface {
  kind: "code";
  code: string;
  language?: string;
  title?: string;
  // 1-based line number the displayed code starts at (e.g. 80 for "lines
  // 80-150 of x.ts"). The viewer renders line numbers starting here instead
  // of 1, so an agent can show an excerpt with its original line numbers.
  lineStart?: number;
}

// Every surface optionally carries a server-assigned id — a short, stable
// identifier for per-surface targeting (append/edit/remove/reorder). The id
// is assigned by normalizeSurfaceIds on create/update and preserved across
// per-surface mutations; full-replace updates assign fresh ids.
export type Surface =
  | (HtmlSurface & { id?: string })
  | (DiffSurface & { id?: string })
  | (ImageSurface & { id?: string })
  | (MarkdownSurface & { id?: string })
  | (TerminalSurface & { id?: string })
  | (MermaidSurface & { id?: string })
  | (JsonSurface & { id?: string })
  | (CodeSurface & { id?: string });

// --- knobs ---
// Mirrors tunekit's `usePane` config shape as plain data, so the viewer can hand
// a design's knobs to tunekit unchanged while the server never imports tunekit.
// Value-carrying controls, and tunekit's action: a button that tells the page to play
// something (a `mockpit:action` event), with no value a reply could carry. Its slot and
// folder are not knobs, and folders are flattened into dotted paths.

export interface SliderKnob {
  type: "slider";
  value: number;
  min: number;
  max: number;
  step?: number;
}
export interface ToggleKnob {
  type: "toggle";
  value: boolean;
}
export type KnobOption = string | { value: string; label: string };
export interface SelectKnob {
  type: "select";
  value?: string;
  options: KnobOption[];
  // false: a dropdown in Tune, never pictured. For what a still can't show, such as how a
  // page moves on a click, whose every value would draw the same picture.
  pictures?: false;
}
export interface ColorKnob {
  type: "color";
  value?: string;
  gradient?: boolean;
  contrast?: string;
  options?: KnobOption[];
}
export interface TextKnob {
  type: "text";
  value?: string;
  placeholder?: string;
}
export interface SpringKnob {
  type: "spring";
  stiffness?: number;
  damping?: number;
  mass?: number;
  visualDuration?: number;
  bounce?: number;
}
export interface EasingKnob {
  type: "easing";
  duration: number;
  ease: [number, number, number, number];
}
export interface ImageKnob {
  type: "image";
  value?: string;
  options?: KnobOption[];
}
export interface ActionKnob {
  type: "action";
  label?: string;
}
// [default, min, max, step?] — tunekit's slider-tuple notation.
export type KnobAxis = [number, number, number] | [number, number, number, number];
export interface PadKnob {
  type: "pad";
  x?: KnobAxis;
  y?: KnobAxis;
  labels?: { x?: string; y?: string };
}
// Shown only while every knob it names is at one of the values listed: what it changes
// can't be seen otherwise (a side for a pile that has none).
export interface KnobWhen {
  when?: Record<string, KnobPrimitive[]>;
}
export type KnobPrimitive = string | number | boolean;
export type ExplicitKnob = (
  | SliderKnob
  | ToggleKnob
  | SelectKnob
  | ColorKnob
  | TextKnob
  | SpringKnob
  | EasingKnob
  | ImageKnob
  | PadKnob
  | ActionKnob
) &
  KnobWhen;
// tunekit's shorthands: a number or tuple is a slider, a boolean a toggle, a
// string a color or text.
export type KnobConfig = ExplicitKnob | KnobAxis | number | boolean | string;
// Keyed by path: "size" is global, "body.size" belongs to the `body` part.
export type Knobs = Record<string, KnobConfig>;
export interface PadValue {
  x: number;
  y: number;
}
export type KnobValue = number | boolean | string | PadValue | SpringKnob | EasingKnob;

// --- project › design › state › alternative › version ---

// Structure is declared, never assumed: a design is an idea until the agent
// calls it a screen (one of the product's) or a component (a reusable design screens
// instance; being included makes an idea one). The Board lays out each kind in use.
export type DesignKind = "screen" | "component" | "idea";
// What an idea would become once used, when it is for no design yet: a screen or a
// component is made from what the user uses, a flow or a system change is the agent's.
export type IdeaBecomes = "screen" | "component" | "flow" | "system";
export const IDEA_BECOMES: readonly IdeaBecomes[] = ["screen", "component", "flow", "system"];
export const isIdeaBecomes = (v: unknown): v is IdeaBecomes =>
  IDEA_BECOMES.includes(v as IdeaBecomes);
export const isDesignKind = (k: unknown): k is DesignKind =>
  k === "screen" || k === "component" || k === "idea";
// An alternative's review state. An alternative-bound answer puts the chosen alternative in
// use and releases its siblings in that state; archived alternatives stay in view,
// muted, and are restorable. "accepted" is storage's word for in use; every
// view says `inUse` (alternativeStatus).
export type PostStatus = "open" | "accepted" | "archived";
export type AlternativeStatus = "open" | "inUse" | "archived";
export const alternativeStatus = (status: PostStatus): AlternativeStatus =>
  status === "accepted" ? "inUse" : status;

// Still in the running: what the user can choose between.
export const isLive = (status: PostStatus | AlternativeStatus): boolean =>
  status === "open" || status === "accepted" || status === "inUse";

// The version an alternative is resolved at when nothing names one: the version in
// use when accepted, else its latest.
export const inUseVersion = (post: Pick<Post, "status" | "version" | "acceptedVersion">): number =>
  post.status === "accepted" ? (post.acceptedVersion ?? post.version) : post.version;

type VersionLine = Pick<
  Post,
  "status" | "version" | "acceptedVersion" | "hiddenVersions" | "stayedVersion"
> & { history: { version: number }[] };

// One entry ref as a variants design names it to the agent: `variant`, not `alternative`.
export const asVariant = <T extends { alternative?: string | null }>(x: T) => {
  const { alternative, ...rest } = x;
  return { ...rest, variant: alternative };
};
export const asVariants = <T extends { alternative?: string | null }>(xs: T[]) => xs.map(asVariant);

export const newestVisible = (post: VersionLine): number => {
  const hidden = post.hiddenVersions ?? [];
  const visible = [post.version, ...post.history.map((h) => h.version)].filter(
    (v) => !hidden.includes(v),
  );
  return visible.length ? Math.max(...visible) : post.version;
};

// What stands for one line of versions: the newest wins until the user presses Use
// this, and then only their pick does. A version they hid doesn't win.
export const currentVersion = (post: VersionLine): number =>
  post.status === "accepted" ? inUseVersion(post) : newestVisible(post);

// A newer version than the one in use, which asks before it takes over. Unset until
// the agent publishes past what the user picked or last chose to stay on.
export const changedTo = (post: VersionLine): number | undefined => {
  if (post.status !== "accepted") return undefined;
  const newest = newestVisible(post);
  return newest > Math.max(inUseVersion(post), post.stayedVersion ?? 0) ? newest : undefined;
};

// The alternative the agent would pick for a state, read off its questions. Parallel
// alternatives arrive within minutes of each other, so none of them is "the newest", and
// this is the only thing that says one of them leads.
export const recommendedAlternative = (
  asks: Pick<Ask, "state" | "options">[],
  state: string | null,
): string | undefined => {
  for (const a of asks) {
    if (a.state !== undefined && a.state !== state) continue;
    const pick = a.options.find((o) => o.recommended && o.alternative);
    if (pick) return pick.alternative;
  }
  return undefined;
};

// An alternative as it stood at one of its versions (current or retained), or null
// when that version is gone.
export function postAtVersion(post: Post, version: number): Post | null {
  if (version === post.version) return post;
  const old = post.history.find((h) => h.version === version);
  if (!old) return null;
  const { from: _f, prompt: _p, author: _a, contract: _c, system: _s, ...rest } = post;
  return {
    ...rest,
    version: old.version,
    title: old.title,
    surfaces: old.surfaces,
    updatedAt: old.at,
    ...(old.from === undefined ? {} : { from: old.from }),
    ...(old.prompt === undefined ? {} : { prompt: old.prompt }),
    ...(old.author === undefined ? {} : { author: old.author }),
    ...(old.contract === undefined ? {} : { contract: old.contract }),
    ...(old.system === undefined ? {} : { system: old.system }),
  };
}

// The alternative's newest version not after design version `n` — what the stage
// showed when a draft or reply was bound to n (the viewer's frameVersion).
export function versionAt(post: Pick<Post, "version" | "history">, n: number): number {
  const versions = [post.version, ...post.history.map((h) => h.version)];
  const fit = versions.filter((v) => v <= n);
  return fit.length ? Math.max(...fit) : Math.min(...versions);
}

export interface AskOption {
  id: string;
  label: string;
  // Picking this option means "this look": the alternative it names is accepted.
  alternative?: string;
  // With an alternative: "this exact version of it" — accepted pinned there, not at
  // the version the reply was made on. Its state is `optionState`.
  version?: number;
  // Picking this option means "these knob values".
  set?: Record<string, KnobValue>;
  // Picking this option makes this palette of the project's system the default.
  palette?: string;
  // The one the agent would pick: a quiet mark on it, never a label.
  recommended?: true;
  // A live alternative the question chooses between that the agent never put in it,
  // added by mockpit (alternativeQuestion.ts). Stored once a Send answers the question.
  added?: true;
}

// One knob value and what makes it draw: a style that holds only while it is chosen,
// or, with the knob at a part's path, a new swap of that part.
export interface AnswerAddition {
  knob: string;
  value: string;
  style?: string;
  swap?: string;
  // Bumped each time the agent revises what the value draws; absent is the first.
  rev?: number;
}

export type AskAnswer = string | string[];

// One hidden answer: its label as it was, so it still reads after the agent drops
// it, and the user's optional why.
export interface HiddenAnswer {
  id: string;
  label: string;
  why?: string;
  // An alternative answer's alternative: hiding it archived that, and restoring it unhides it.
  alternative?: string;
}

// What the user said about a question's answers besides choosing one: the ones kept
// for later and the ones hidden. Saved on the click, never waits for a Send; the next
// Send or More answers carries it to the agent while `unsent`.
export interface AnswerStanding {
  kept: string[];
  hidden: HiddenAnswer[];
  // Kept whole screens (alternative answers) the agent changes along with the one in use,
  // rather than leaving them as they were.
  carried?: string[];
  // By kept answer: when it started waiting, the reply that set it aside. A kept
  // screen counts the versions the one in use gained since.
  since?: Record<string, string>;
  unsent?: true;
}

// A named set of knob values ("Big dots, blue"): only the knobs it changes from a frame's
// defaults. Stored with the design it was made on and offered on every design that
// declares each knob it sets (looks.ts).
export interface Look {
  name: string;
  values: Record<string, KnobValue>;
  author: Author;
  at: string;
}

// The user's mark on a frame or sheet cell: Main (primary selection), Keep (parked
// backup), or Deleted (hidden from UI with silent ruledOut tombstone for the agent).
// A frame worn in a look or knob values, as a sheet cell shows it, is marked apart from
// the frame as it is. Saved on the click and stored with the design (marks.ts).
// Archived is a mark as `read` lists it for archived alternatives.
export type StoredMarkKind = "main" | "keep" | "deleted";
export type MarkKind = StoredMarkKind | "archived";
export interface Mark {
  state: string | null;
  alternative: string;
  // A look's name, with the values it set when marked.
  look?: string;
  values?: Record<string, KnobValue>;
  kind: StoredMarkKind;
  at: string;
  by: Author;
}

// The state a version option names a version in: the ask's state, else the
// design's first (`ask` accepts version options without a state only while the
// design has one).
export const optionState = (ask: Pick<Ask, "state">, design: { states: string[] }): string | null =>
  ask.state ?? design.states[0] ?? null;

// A structured question from the agent. `scope` says what it decides: the whole
// design, one state, or one part.
export interface Ask {
  id: string;
  text: string;
  scope: "design" | "state" | "part";
  state?: string;
  // A design-wide or a part question: the states where its answers can be seen, best
  // first. It still shows on every state it would; these are where it takes the user.
  states?: string[];
  part?: string;
  options: AskOption[];
  multi?: boolean;
  // The agent's word that these answers are all there are ("Still stands?": Yes or No),
  // which nothing in the options can tell: the viewer offers no way to ask for more.
  allowMore?: false;
  // The id of an ask this one depends on: it waits until that one is answered
  // and its pictures then show that answer.
  after?: string;
  // Set when a reply answered it; an ask with none of answer, other or comment is
  // still open.
  answer?: AskAnswer;
  // The user's write-in under the viewer's "Other…" option.
  other?: string;
  // The user's comment qualifying the answer ("Table on desktop, Cards on mobile").
  comment?: string;
  // Option id → the user's comment on that one answer, picked or not ("not this, but its
  // colour"). Kept by answer so a comment never drifts to another pick.
  answerComments?: Record<string, string>;
  // Asset ids of the images the user attached to the write-in / the comment.
  otherImages?: string[];
  commentImages?: string[];
  // Set when the user archived the design with this ask still open: left
  // unanswered, as not worth answering. Neither open nor answered.
  dismissed?: true;
  at: string;
}

// The viewer's write-in option on every ask. Reserved, so a delivered
// `{id: "other", other: true}` choice never shadows an option the agent declared.
export const OTHER_ID = "other";

// Which block of a written document a comment is on: the surface in the stack, the
// block's place in it, its tag ("p", "h2", "li", "pre", "diagram"...) and its text.
// The text is what finds the block again in a later version, since places move.
export interface ParagraphAnchor {
  surface: number;
  index: number;
  kind: string;
  text: string;
}
// As far as a block's text is carried: the frame clips to it, the host and the
// server re-clip, so it also bounds what one comment can repeat back to an agent.
export const PARAGRAPH_TEXT_MAX = 600;
export const PARAGRAPHS_MAX = 500;

// A comment the user left on a part (or, with part null, anywhere on the render
// via the Mark tool, or on a paragraph of a document). Rides inside the reply rather
// than as its own comment.
export interface PartCommentAnchor {
  offset?: [number, number];
  quote?: string;
  selector?: string;
  box?: number[];
  paragraph?: ParagraphAnchor;
  // The stage width (CSS px) the comment was placed at: the same page reflows
  // at another width, so the agent and the viewer can tell which layout it meant.
  width?: number;
}
// A one-tap verdict on a part (or, with part null, on the alternative itself),
// for a reviewer on a phone who would rather not type: like, dislike, or
// "more like this". Rides as a part comment, so it travels in the one reply.
export const REACTIONS = ["up", "down", "more"] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface PartComment {
  part: string | null;
  state: string | null;
  // "" on a reaction with nothing typed.
  text: string;
  anchor?: PartCommentAnchor;
  reaction?: Reaction;
  // The alternative on stage when the reaction was made: the same part differs by look.
  alternative?: string;
  // The version it is about, when that is not simply the latest: Focus can have an
  // older version on stage, so a reaction can point at one.
  version?: number;
  // The comparison values visible on the frame when the user left this feedback.
  values?: Record<string, KnobValue>;
  // A steer (Borrow in Focus): make a new version of this one (alternative@version) that takes
  // a part from another, `from` as agents write it ("felt@2"). `part` only when
  // the user picked a declared one; otherwise `text` says what to take.
  borrow?: { from: string; part?: string };
}

// What a reply says about one alternative outside the ask flow: the user's Use or New
// version. A Use of the user's picks names the first (Main first) and carries them all.
export interface ReplyVerdict {
  kind: "use" | "revise";
  state: string | null;
  alternative: string;
  // On a use: the version put in use, the one the user was looking at.
  version?: number;
  picks?: UsedPick[];
}

// One pick a Use put in use: the frame at the version it was at, the look or values it was
// picked in, and the frame's own tune; together they became the defaults of its copy in the
// design the idea is for.
export interface UsedPick {
  state: string | null;
  alternative: string;
  version: number;
  main?: true;
  look?: string;
  values?: Record<string, KnobValue>;
  tuned?: Record<string, KnobValue>;
  // The entry it became there, when that isn't its own name.
  as?: string;
}

// Something the user asked of the agent, waiting in the draft with everything else until
// Send: more answers to a question, a kept screen brought up to date, a new version of a
// frame, a state the screen lacks, a drawing of a planned one.
export type DraftRequest =
  | { kind: "more"; ask: string; note?: string; like?: string }
  | { kind: "update"; ask: string; option: string }
  | { kind: "revise"; state: string | null; alternative: string; version?: number }
  | { kind: "state"; name: string; detail?: string }
  | { kind: "draw"; state: string | null };
export const MAX_REQUESTS = 40;

// Alternative → knob path → value. A tune belongs to the frame it was made on: tuning
// one alternative leaves its siblings as they were. An alternative's name is the same
// take across states, so its tune follows it from state to state.
export type TunedOn = Record<string, Record<string, KnobValue>>;

export const tunedCount = (t: TunedOn | undefined): number =>
  Object.values(t ?? {}).reduce((n, values) => n + Object.keys(values).length, 0);

// The user's unsent picks, tuned values and comments for one design. Lives
// server-side so it survives a reload; never delivered until Send.
export interface Draft {
  // The alternative version on stage when the draft was made; a newer version
  // arriving mid-answer leaves the draft bound to this one.
  version: number;
  answers: Record<string, AskAnswer>;
  // part → the alternative the user borrowed it from.
  borrowed: Record<string, string>;
  tunedOn: TunedOn;
  comments: PartComment[];
  // askId → the write-in under "Other…" / the comment on that question. Optional
  // because drafts stored before they existed lack them.
  others?: Record<string, string>;
  askComments?: Record<string, string>;
  // askId → asset ids attached to that write-in / comment. An attachment with no
  // text still counts: its write-in or comment is then present as "".
  otherImages?: Record<string, string[]>;
  askCommentImages?: Record<string, string[]>;
  // askId → option id → a comment on that one answer.
  answerComments?: Record<string, Record<string, string>>;
  requests?: DraftRequest[];
  // The message the user typed for the Send as a whole.
  text?: string;
  updatedAt: string;
}

// The user's one batched answer — the payload of a kind:"reply" comment.
export interface Reply {
  designId: string;
  version: number;
  answers: Record<string, AskAnswer>;
  borrowed: Record<string, string>;
  // The Main frame's tuned values, for agents that read tuning as design-wide; kept one
  // release beside `tunedOn`. A reply from before tunes belonged to a frame has only
  // this, and it applied to every alternative.
  tuned: Record<string, KnobValue>;
  // By alternative, what each frame was tuned to.
  tunedOn?: TunedOn;
  comments: PartComment[];
  others?: Record<string, string>;
  askComments?: Record<string, string>;
  otherImages?: Record<string, string[]>;
  askCommentImages?: Record<string, string[]>;
  answerComments?: Record<string, Record<string, string>>;
  text?: string;
  // Sent to a session other than the design's owner, so it has to read up first.
  routed?: true;
  // The user asked for more answers to one question instead of answering it, maybe
  // more like one of them (`like`, an option id).
  more?: { ask: string; note?: string; like?: string };
  // The standings that changed since the last reply, by ask id, as they were sent.
  standings?: Record<string, AnswerStanding>;
  // A kept screen brought up to date with the one in use, once.
  update?: { ask: string; option: string };
  verdict?: ReplyVerdict;
  // Everything the user asked for in this Send, in the order asked. `more`, `update` and a
  // revise `verdict` repeat the first of each kind for readers from before.
  requests?: DraftRequest[];
  // Only on stored rows, from when an archive was written to the agent's stream: the
  // thread still lists them, and they are never delivered (feedbackBatch.ts).
  archived?: { dismissed: string[] };
  // Neither an answer nor an archive: the user moved the design themselves
  // (another kind, another area; null area: none), which the agent must hear.
  edited?: DesignEdit;
  // On an idea for a design: what the alternative put in use became there.
  usedIn?: StoredUsedIn;
  // What this decision requires that only the moment knew: the states an alternative
  // couldn't drop into, and a Ready mark's pieces. Everything else a batch says it needs
  // (gaps, instanceIn, spec) is worked out at delivery from the designs as they stand.
  followUps?: StoredFollowUps;
  // What this reply changed on the project's system: the revision it made and how.
  // Alone (no design) it is the user's hand on the System page.
  system?: { project: string; rev: number; changes: string[] };
}

export interface UsedIn {
  // The design's slug as it was then.
  target: string;
  // Made by this use, from an idea that was to become it.
  created?: true;
  // `added`: a new entry beside the state's others, which no entry's name matched and
  // no earlier use from the idea had landed on; a later use from the idea replaces it.
  copies: { state: string | null; alternative: string; version: number; added?: true }[];
  // Says in words what `added` means, so nobody reads a new shipped entry as a revision.
  note?: string;
}
// As a reply stores it: the target by id, so a rename changes nothing stored, and where
// the used alternative is drawn, which the batch's gaps are read against.
export interface StoredUsedIn extends UsedIn {
  targetId?: string;
  drawn?: (string | null)[];
}
export interface ApplyTo {
  target: string;
  // The states the alternative is drawn in, those the target has and those it lacks.
  states: { matched: (string | null)[]; missing: (string | null)[] };
}
export interface StoredFollowUps {
  apply?: { targetId: string; states: ApplyTo["states"] };
  lift?: Lift;
  // A flow idea used: its steps are placed on screens by the agent, worked out at delivery.
  placeFlow?: true;
}

// A flow idea in use, for the agent to place: its steps in order, each with the
// alternative it shows, and the screens it could land on (the idea's area, else all).
export interface PlaceFlow {
  flow: string;
  steps: { name: string; alternative?: string }[];
  area: string | null;
  screens: { slug: string; title: string; states: (string | null)[]; planned?: true }[];
  // Screens past the 40 listed (`read --area` or `read` without a design has all).
  more?: number;
}

// What the design an idea is for has that the alternative used there doesn't draw: its
// other states, and on a variants design the other variants of the states it landed in.
export interface Gaps {
  target: string;
  states?: (string | null)[];
  variants?: { state: string | null; names: string[] }[];
  // How many states and variant names past the 40 a list says (`read <target>` has all).
  more?: number;
}

// The designs that show a component that just changed, Ready or not as they stand. The
// component's own `ready` is its mark, which the change makes read Changed.
export interface InstanceIn {
  component: string;
  ready: boolean;
  designs: { slug: string; kind: DesignKind; ready: boolean }[];
  // Hosts past the 40 listed (`read --tree` names every one in instanceIn).
  more?: number;
}

// A product design whose decisions are newer than its spec (or that has none).
export interface SpecFollowUp {
  design: string;
  decisions: number;
  noSpec?: true;
}

// What a decision requires beyond answering it, by what and where, never as prose:
// mockpit works out each from the reply and what it changed, at delivery.
export interface FollowUps {
  // An alternative used in a design whose states it couldn't drop into.
  apply?: ApplyTo;
  gaps?: Gaps;
  instanceIn?: InstanceIn;
  spec?: SpecFollowUp[];
  // A screen just marked Ready: what it draws itself (lift.ts).
  lift?: Lift;
  placeFlow?: PlaceFlow;
}

// What a design an idea is for has ruled out, handed to whoever explores for it so it
// isn't offered again: an archived alternative, a hidden answer, a decision's "Not:".
export interface RuledOut {
  name: string;
  reason?: string;
  when?: string;
}

// What a screen marked Ready draws itself, for the agent to lift into components
// (lift.ts): told once, in the mark's feedback batch.
export interface LiftPart {
  name: string;
  label?: string;
  // The states whose covered versions show it.
  states: (string | null)[];
  // The other designs whose versions show a part of the same name.
  alsoIn?: string[];
}
// A part named like a library component: a copy drawn where an instance belongs.
export interface LibraryCopy extends LiftPart {
  component: string;
}
export interface Lift {
  parts: LiftPart[];
  likeLibrary: LibraryCopy[];
}

export interface DesignEdit {
  kind?: DesignKind;
  area?: string | null;
  // Whether an idea's entries all ship together (Set) or compete (Alternatives).
  set?: boolean;
  // The sections of the spec the user just wrote by hand; null where they cleared one.
  spec?: { purpose?: string | null; behaviour?: SpecLine[] | null };
  // The user marked the design Ready, or took the mark off.
  ready?: { ready: boolean; at: string };
  // From when alternatives could hang under a lead; stored rows still carry it.
}

// The settings key prefix of a project's areas (`areas:<project>`): a JSON array of
// `ProjectArea`, in the order the Board lists them as pages, each with what it is for.
export const AREAS_SETTING = "areas";
// A project's own description (`description:<project>`), a `Described`.
export const PROJECT_DESCRIPTION_SETTING = "description";
// The user's hand edits to a project's decision log (`decisions:<project>`).
export const DECISION_EDITS_SETTING = "decisions";
// By design id: when the agent was told, once, to move a product design's alternatives
// into an idea for it.
export const ALTERNATIVES_NUDGED_SETTING = "alternativesNudged";

// Whoever wrote a description last: a user's stands against agents until they clear it.
export type Author = "agent" | "user";
export interface Described {
  text: string;
  by: Author;
  at: string;
}
// One area as the project names it: listed in the project's order, or `alphabetical`, kept only
// for its description among the areas the order leaves to the alphabet. A description
// never ranks an area. An ordered area with no description is only ordered.
export interface ProjectArea {
  name: string;
  description: string;
  by?: Author;
  alphabetical?: true;
}
// One line, for the project and for each of its areas.
export const MAX_PROJECT_DESCRIPTION = 300;

// A design's own record, what a build agent reads beside the picture: what it is for,
// and how it works where the picture can't show it. An agent drafts it, the user
// corrects it by hand, later agents read it. The decisions are not stored here: they
// are the design's lines of the decision log, derived on every read.
export type SpecSection = "purpose" | "behaviour";
export interface SpecLine {
  text: string;
  // The state it is about, when it is about one.
  state?: string;
  // A data-part: the line is an annotation, pinned to that part while the spec is open.
  part?: string;
}
export interface DesignSpec {
  purpose: string;
  behaviour: SpecLine[];
  // Whoever wrote it last, and when.
  by: Author;
  at: string;
  // The sections the user wrote by hand: each stands against agents until they clear it.
  held?: SpecSection[];
}
// Purpose and every line together; agents read all of it on every read of the design.
export const MAX_SPEC = 8000;
export const MAX_SPEC_LINES = 60;

// The user's one mark on a screen or component: this is the version. It records what
// each state showed when they marked it, so a newer version arriving reads as Changed
// (derived, never stored: ready.ts) until the design shows that again or they mark it
// again. `name` is the entry's alternative name as stored.
export interface ReadyCover {
  state: string | null;
  name: string;
  version: number;
}
export interface DesignReady {
  at: string;
  covers: ReadyCover[];
  // The states the design declared then, drawn or not: one declared since is a change
  // even before anything is drawn on it.
  states: (string | null)[];
}

// What the user said about a state a declared screen doesn't have yet.
export type StateOutline = "dismissed" | "requested";

// Declared and not drawn yet: a screen or component the agent planned, which its next
// publish swaps. An undeclared design with nothing in it is no plan, only empty.
export const isPlanned = (design: { kind: DesignKind }, alternatives: number): boolean =>
  design.kind !== "idea" && alternatives === 0;

export interface Design {
  id: string;
  project: string;
  slug: string;
  title: string;
  kind: DesignKind;
  // Where in the product it belongs, in the project's own words ("Shell",
  // "Food"): its page of the Board. null puts it on No area.
  area: string | null;
  // What a component does, in any word ("Actions", "Cards"): the library's heading for
  // it. A component with no area is shared, and the shared ones are listed by group.
  // Nothing is stored for a group itself: it is there while a component names it.
  group: string | null;
  // The code path that implements it (e.g. "apps/web/src/shell"), shown as
  // plain text; never checked against a filesystem.
  source: string | null;
  // Ordered state labels; [] means a single-state design whose posts carry state null.
  states: string[];
  asks: Ask[];
  knobs: Knobs;
  // The device widths the design is judged at, side by side on a canvas; [] lets
  // the viewer choose one for the screen it is on.
  widths: number[];
  draft: Draft | null;
  // The agent conversation currently driving this design (its latest writer), so a
  // reply lands on the cursor of the session that is waiting for it.
  sessionId: string | null;
  // An idea the user gathers candidates into from across the project, rather than
  // one an agent started. It has no session until an agent writes to it. The name is
  // in `read`'s contract, so it waits for the words release.
  shortlist: boolean;
  // Only on an idea: the screen or component (by id) it explores, which Use
  // changes, or a flow it was placed as (`flow:<name>`, flowFor). null: for nothing yet.
  for: string | null;
  // Only on an idea for nothing yet: what it would become.
  becomes: IdeaBecomes | null;
  // Its entries are variants that all ship (a component's sizes or tones), not
  // alternatives to choose between: nothing on it is chosen, and agents name them
  // as variants. Only a screen or a component holds variants.
  variants: boolean;
  // Only on an idea: its entries are a Set (AND — all ship together, each styled
  // independently via per-knob Main) rather than competing Alternatives (OR — pick one).
  set: boolean;
  // When the user archived it: off the working shelf, its open asks dismissed, until
  // they restore it or an agent asks something new. null while it is live.
  archivedAt: string | null;
  // Why, if there is a why: their own line, or the note on what they last sent.
  // Kept as information; nothing reads it as an instruction.
  archiveReason: string | null;
  spec: DesignSpec | null;
  // Only the user sets it, and only on a screen or component.
  ready: DesignReady | null;
  // By state name, only what the user has said; {} when nothing. Kept apart from
  // `states` because a dismissed state isn't one of the design's.
  stateOutlines: Record<string, StateOutline>;
  // What answers brought so they could draw themselves: never removed or redefined.
  answerAdditions: AnswerAddition[];
  // By ask id (the built-in Which alternative? included): kept and hidden answers.
  standings: Record<string, AnswerStanding>;
  // In the order they were made; one name each.
  looks: Look[];
  // One per frame, look and values: the user's picks and Main.
  marks: Mark[];
  createdAt: string;
  updatedAt: string;
}

// One component included in a page, pinned to an exact version (snapshot
// semantics: pulling a newer version is an explicit new page version). `slug`
// names a design in the same project.
export interface Instance {
  slug: string;
  variant: string;
  version: number;
  // The tag named this version; otherwise it was the latest when rendered.
  pinned?: true;
}

export interface PostVersion {
  version: number;
  title: string;
  surfaces: Surface[];
  at: string;
  // The version this one was based on — usually the previous one, but an agent
  // may branch from any earlier version.
  from?: number;
  // What prompted this version. Empty for the initial version.
  prompt?: string;
  author?: string;
  // The session that published it; absent on versions from before it was kept.
  publishedBy?: string;
  // Set when the agent replaced it in place before the user acted on it.
  amendedAt?: string;
  // The render contract it was published under (absent: 1, before cascade
  // layers) and the project system's revision at the time.
  contract?: number;
  system?: number;
}

// An alternative of one state of a design.
export interface ForkRef {
  alternative: string;
  version: number;
}

// The version a gathered candidate is a copy of, in another design of the project.
export interface CopyRef {
  design: string;
  state: string | null;
  alternative: string;
  version: number;
  // Used from an idea onto the screen or component it is for: the version of this
  // alternative the copy became. A gathered candidate is a copy from its first version.
  asVersion?: number;
}

export interface Post {
  id: string;
  sessionId: string;
  design: string;
  state: string | null;
  alternative: string;
  status: PostStatus;
  title: string;
  surfaces: Surface[];
  createdAt: string;
  updatedAt: string;
  version: number;
  history: PostVersion[];
  // Per-part knob overrides for this alternative.
  knobs?: Knobs;
  // A line or two on what this alternative is, shown beside it so the design itself
  // carries no captions. Stays across versions until replaced.
  description?: string;
  // The component versions this version rendered with when published, nested
  // ones included (instances.ts); rendering follows the latest unless pinned.
  instances: Instance[];
  // The alternative (in the same state) and version this one was forked from: the
  // lineage tree. Absent on an alternative started from scratch.
  forkedFrom?: ForkRef;
  // Set on a shortlist's candidates; stays across the versions an agent adds.
  copiedFrom?: CopyRef;
  // Set only while accepted: the version the user put in use. The agent may
  // publish newer ones; export and instances keep showing this one until the user
  // chooses again, so a decision never drifts under them.
  acceptedVersion?: number;
  // Versions hidden from the history, by the user or by an agent asked to tidy up.
  // Hidden, not removed: replies, instances and the version in use may still point at
  // one, so it still renders.
  hiddenVersions?: number[];
  // Why it was archived, if the user said. Goes when it comes back.
  archiveReason?: string;
  // When it was archived. Absent on anything archived before this was kept.
  archivedAt?: string;
  // While in use: the newest version the user looked at and chose not to take, so
  // it stops asking until a newer one comes.
  stayedVersion?: number;
  // Provenance of the CURRENT version — the same fields a PostVersion
  // carries; on the next update they move into the history entry.
  from?: number;
  prompt?: string;
  author?: string;
  publishedBy?: string;
  amendedAt?: string;
  contract?: number;
  system?: number;
  // How often a version of this alternative was rewritten in place (amended or
  // withdrawn). A version number alone no longer names fixed content, so
  // render caches and frame URLs carry this too.
  rewrites?: number;
}

// A screen is one state of one design, by slug (state null for a single-state
// design). A flow is the screens the user moves between, in order; the same
// screen may be a step of several flows.
export interface FlowStep {
  design: string;
  state: string | null;
}
export interface Flow {
  project: string;
  name: string;
  steps: FlowStep[];
  createdAt: string;
  updatedAt: string;
}
export const sameScreen = (a: FlowStep, b: FlowStep) =>
  a.design === b.design && a.state === b.state;

// An idea placed as a flow names it in `for` with this prefix; a design id never has a colon.
export const FLOW_FOR = "flow:";
export const flowFor = (v: string | null | undefined): string | null =>
  v?.startsWith(FLOW_FOR) ? v.slice(FLOW_FOR.length) : null;
// An idea that tells a flow: its states are the steps, in order.
export const isFlowIdea = (d: { kind: string; becomes?: string | null; for?: string | null }) =>
  d.kind === "idea" && (d.becomes === "flow" || flowFor(d.for) !== null);

// What search reads: every name a design goes by, and none of its surfaces.
export interface JumpRows {
  designs: {
    id: string;
    project: string;
    slug: string;
    title: string;
    kind: DesignKind;
    area: string | null;
    states: string[];
    asks: Ask[];
    widths: number[];
    archivedAt: string | null;
    updatedAt: string;
  }[];
  alternatives: {
    designId: string;
    state: string | null;
    alternative: string;
    description: string | null;
    status: PostStatus;
  }[];
}

export interface ProjectSummary {
  name: string;
  designs: number;
  // Open asks across the project's designs.
  open: number;
  lastActiveAt: string;
  sessions: number;
}

// A team's own component CSS on the CDN allowlist: addressable in
// `surfaces[].kits` like a bundled kit. `doc` is the class cheat sheet the brief
// prints when this kit is the project's default.
export interface ProjectKit {
  id: string;
  href: string;
  script?: string;
  doc: string;
}

// Each part is present only when the repo has that file.
export interface DesignFiles {
  designMd?: {
    name: string;
    colors: Record<string, string>;
    typography: Record<string, Record<string, string>>;
    rounded: Record<string, string>;
    spacing: Record<string, string>;
    components: Record<string, Record<string, string>>;
    headings: string[];
    dos: string;
  };
  tokens?: {
    files: string[];
    // Before the cap; `values` holds at most 400.
    count: number;
    // Every token name, dots as dashes, is declared in the frame's stylesheet.
    cssVars: boolean;
    values: Record<string, string>;
    // Each token's DTCG `$type`, where the file gave one.
    types?: Record<string, string>;
  };
  shadcn?: { style: string; baseColor: string; iconLibrary: string; components: string[] };
}

// One installed Iconify JSON set: the uploaded asset holding it and how many
// visible icons it has.
export interface IconSetRef {
  prefix: string;
  assetId: string;
  count: number;
}

export type CommentAnchor =
  | {
      kind: "point";
      surfaceIndex: number;
      surfaceId?: string;
      surfaceKind?: SurfaceKind;
      postVersion: number;
      x: number;
      y: number;
    }
  | {
      kind: "rect";
      surfaceIndex: number;
      surfaceId?: string;
      surfaceKind?: SurfaceKind;
      postVersion: number;
      x: number;
      y: number;
      w: number;
      h: number;
    }
  | {
      kind: "lineRange";
      surfaceIndex: number;
      surfaceId?: string;
      surfaceKind?: SurfaceKind;
      postVersion: number;
      startLine: number;
      endLine: number;
      file?: string;
    }
  | ({ kind: "part"; part: string; state: string | null } & PartCommentAnchor);

// A reply is a comment with a kind, so delivery reuses the one cursor.
export type CommentKind = "comment" | "ask" | "reply";

// One point-and-comment marker drawn over a rendered surface (the Mark tool).
// Everything here is DATA: the overlay lives in the trusted viewer origin and
// renders it as text nodes / positioned elements, never as HTML.
export interface Anchor {
  // The `@n` token that ties this marker to its mention in the comment text.
  ref: string;
  shape: "pin" | "rect" | "circle";
  // [x,y] for a pin, [x,y,w,h] for rect/circle — normalized 0..1 of the surface.
  box: number[];
  surfaceIndex: number;
  postVersion: number;
  // CSS path and first line of visible text, answered by the sandbox hit test.
  path?: string;
  text?: string;
  // Viewport preset (390 | 820 | 1280) in use when the marker was drawn.
  viewport?: number;
}

export interface Comment {
  id: string;
  seq: number;
  sessionId: string;
  designId: string | null;
  postId: string | null;
  author: string;
  text: string;
  createdAt: string;
  // Optional anchor on a rendered area, line or part. Data only: render with
  // text/positioned elements in the trusted viewer, never as HTML.
  anchor?: CommentAnchor;
  kind: CommentKind;
  anchors: Anchor[];
  postVersion: number | null;
  viewport: number | null;
  // Set on kind "reply": the user's batched answer.
  payload?: Reply;
}

// An uploaded blob (image, arbitrary file) the agent pushes once and references
// by id. Stored apart from surfaces so binary never bloats the surfaces JSON or
// the 2 MB post limit. `data` is raw bytes — base64 is an edge-only encoding.
export type AssetKind = "image" | "file";

export interface Asset {
  id: string;
  sessionId: string;
  kind: AssetKind;
  contentType: string;
  byteLength: number;
  filename: string | null;
  data: Uint8Array;
  createdAt: string;
  // Bumped on each serve; drives the reference-aware LRU eviction below.
  lastAccessedAt: string;
}

export interface CreateAssetInput {
  sessionId: string;
  kind: AssetKind;
  contentType: string;
  filename?: string;
  data: Uint8Array;
}

export interface CreateSessionInput {
  agent: string;
  title?: string;
  cwd?: string;
  project?: string;
  // The harness's own conversation id (e.g. Claude Code's). A resumed
  // conversation runs a fresh MCP/CLI process; the key lets it reclaim its
  // session, and with it the feedback cursor, instead of starting a new one.
  key?: string;
}

export interface CreateDesignInput {
  project: string;
  slug: string;
  title?: string;
  kind?: DesignKind;
  area?: string | null;
  group?: string | null;
  source?: string | null;
  states?: string[];
  knobs?: Knobs;
  widths?: number[];
  sessionId?: string | null;
  shortlist?: boolean;
  variants?: boolean;
  set?: boolean;
  for?: string | null;
  becomes?: IdeaBecomes | null;
  looks?: Look[];
}

export interface UpdateDesignInput {
  title?: string;
  kind?: DesignKind;
  // undefined keeps, null clears.
  area?: string | null;
  group?: string | null;
  variants?: boolean;
  set?: boolean;
  for?: string | null;
  becomes?: IdeaBecomes | null;
  source?: string | null;
  states?: string[];
  // Appended to the states as the row stands at the write, unless it is there already, so
  // two writes adding states at once each keep theirs. Ignored when `states` is given.
  addState?: string;
  // The states in a new order. Applied to the states as they stand at the write: one it
  // doesn't name keeps its place after those it does, and a name the design lacks is left out.
  stateOrder?: string[];
  asks?: Ask[];
  knobs?: Knobs;
  widths?: number[];
  sessionId?: string | null;
  // null brings it back, and takes the reason with it.
  archivedAt?: string | null;
  archiveReason?: string | null;
  // null clears.
  spec?: DesignSpec | null;
  ready?: DesignReady | null;
  stateOutlines?: Record<string, StateOutline>;
  answerAdditions?: AnswerAddition[];
  looks?: Look[];
  marks?: Mark[];
  standings?: Record<string, AnswerStanding>;
}

export interface CreatePostInput {
  sessionId: string;
  design: string;
  state: string | null;
  alternative?: string;
  title?: string;
  surfaces: Surface[];
  knobs?: Knobs;
  description?: string;
  instances?: Instance[];
  forkedFrom?: ForkRef;
  copiedFrom?: CopyRef;
  from?: number;
  prompt?: string;
  author?: string;
  publishedBy?: string;
  // Absent: the current contract. A copy passes its original's.
  contract?: number;
  system?: number;
}

export interface UpdatePostInput {
  title?: string;
  surfaces?: Surface[];
  // undefined keeps, null clears.
  knobs?: Knobs | null;
  // undefined keeps, "" clears.
  description?: string;
  instances?: Instance[];
  from?: number;
  prompt?: string;
  author?: string;
  // Re-files the alternative under another state (a single-state design adopting its
  // first named state).
  state?: string | null;
  publishedBy?: string;
  contract?: number;
  system?: number;
  // The version is a copy of an idea's, used on the design the idea is for.
  copiedFrom?: CopyRef;
}

// An in-place replacement of an alternative's latest version: same number and
// creation time. undefined keeps a field, as in UpdatePostInput.
export type AmendPostInput = Omit<UpdatePostInput, "state" | "publishedBy" | "copiedFrom">;

export interface CreateCommentInput {
  sessionId: string;
  designId?: string | null;
  postId?: string | null;
  author: string;
  text: string;
  anchor?: CommentAnchor;
  kind?: CommentKind;
  anchors?: Anchor[];
  postVersion?: number | null;
  viewport?: number | null;
  payload?: Reply;
}

export interface CommentQuery {
  sessionId?: string;
  designId?: string;
  // Only comments on no design: the user's decisions on the project's system.
  noDesign?: boolean;
  postId?: string;
  afterSeq?: number;
}

// Everything one Send writes. The store applies it atomically: the reply
// comment, the answers recorded on the asks, the status flips, the cleared draft.
// What the decision log needs beyond the designs, without any alternative's body.
export interface DecisionAlternative {
  designId: string;
  state: string | null;
  alternative: string;
  status: PostStatus;
  version: number;
  acceptedVersion: number | null;
}
export interface DecisionSources {
  alternatives: DecisionAlternative[];
  // Per design id, when its last reply that answered or chose anything was sent.
  decidedAt: Record<string, string>;
}

export interface CommitReplyInput {
  designId: string;
  sessionId: string;
  text: string;
  payload: Reply;
  asks: Ask[];
  // Each alternative put in use, with the version.
  accept: { id: string; version: number }[];
  archive: string[];
  // Alternatives that leave use without being archived: kept answers.
  release?: string[];
  standings?: Record<string, AnswerStanding>;
  // A lone "use this version" is not a Send: the user's unsent draft stays.
  keepDraft?: true;
  // The session taking the design over, when this reply went to one that isn't its owner.
  owner?: string;
  // What the reply decided for the project's system, written in the same transaction.
  system?: { next: System; summary: string };
}

export interface PostQuery {
  designId?: string;
  sessionId?: string;
}

export interface Store {
  // Every session, or one project's.
  listSessions(project?: string): Promise<Session[]>;
  getSession(id: string): Promise<Session | null>;
  getSessionByKey(key: string): Promise<Session | null>;
  createSession(input: CreateSessionInput): Promise<Session>;
  renameSession(id: string, title: string): Promise<Session | null>;
  removeSession(id: string): Promise<boolean>;
  // Advance the delivered-to-agent comment cursor (never moves backwards).
  markAgentSeen(sessionId: string, seq: number): Promise<void>;
  // Record that the session's agent made a call (agentActiveAt = now).
  touchAgent(sessionId: string): Promise<void>;
  // Hand a quiet session's owed comments to another session: move its cursor
  // to `toSeq` only if its cursor and agentActiveAt still equal what the caller
  // read. True when this call won, so two takers can't both deliver.
  handOff(
    sessionId: string,
    seen: Pick<Session, "agentSeq" | "agentActiveAt">,
    toSeq: number,
  ): Promise<boolean>;

  // Workspace-level key/value settings (e.g. the selected theme id). Returns null
  // for an unset key.
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;

  listProjects(): Promise<ProjectSummary[]>;
  listJumpRows(): Promise<JumpRows>;
  // Newest first; every project when `project` is omitted.
  listDesigns(project?: string): Promise<Design[]>;
  getDesign(id: string): Promise<Design | null>;
  findDesign(project: string, slug: string): Promise<Design | null>;
  createDesign(input: CreateDesignInput): Promise<Design>;
  updateDesign(id: string, patch: UpdateDesignInput): Promise<Design | null>;
  // Cascades the design's posts and comments, and takes its screens out of flows.
  removeDesign(id: string): Promise<boolean>;
  // A new slug, and every reference to the old one in the project rewritten
  // with it, atomically: instance tags and data-goto in every version of every
  // alternative (current and history), recorded instances, flow steps. Null when the
  // design is missing or the slug is taken.
  renameDesign(id: string, slug: string): Promise<Design | null>;
  // Gives a design with no states its first one, and everything it holds moves
  // there: alternatives, flow steps, copies' origins, the draft's comments. Null when
  // the design is missing or already has states.
  nameFirstState(id: string, state: string): Promise<Design | null>;
  // Moves everything keyed by the project name (designs, sessions, flows, the
  // system) to `to`. False when `to` already has designs.
  renameProject(from: string, to: string): Promise<boolean>;

  // The project's system, or null when nothing was ever written to it.
  getSystem(project: string): Promise<System | null>;
  // Stores it at `system.rev` and keeps it as a revision, dropping the oldest
  // past the limit. The caller bumps the rev.
  putSystem(system: System, meta: { sessionId: string | null; summary: string }): Promise<System>;
  // The user's own change to the system and the reply that tells the agent, as one
  // write; no reply when the project has no agent to tell.
  commitSystemDecision(input: {
    system: System;
    summary: string;
    tell: { sessionId: string; payload: Reply } | null;
  }): Promise<Comment | null>;
  // Newest first.
  listSystemRevisions(project: string): Promise<SystemRevisionHead[]>;
  getSystemRevision(project: string, rev: number): Promise<System | null>;

  // One project's flows, in the order they were first declared.
  listFlows(project: string): Promise<Flow[]>;
  // Puts a screen at 1-based `step` of a flow (clamped to its end), creating
  // the flow or moving the screen if it is already a step; step 0 takes it
  // out. A flow left with no steps is gone: null.
  placeFlowStep(
    project: string,
    name: string,
    screen: FlowStep,
    step: number,
  ): Promise<Flow | null>;
  putDraft(designId: string, draft: Draft | null): Promise<Design | null>;

  // Oldest first.
  listPosts(query?: PostQuery): Promise<Post[]>;
  // Every alternative of a project, or of the workspace, without its bodies; oldest first.
  listPostHeads(project?: string): Promise<PostHead[]>;
  // Every live copy of a version in a project, without reading a body.
  listCopies(project: string): Promise<LiveCopy[]>;
  // Alternatives per session, without loading bodies or history.
  countPostsBySession(): Promise<Map<string, number>>;
  // Every (design id, state) of a project that holds an alternative, archived ones included:
  // what a flow step needs to tell a drawn state from a planned one.
  drawnStates(project: string): Promise<{ designId: string; state: string | null }[]>;
  // The live designs of a project that hold looks, with only those: what every read of a
  // design offers from the others.
  looksIn(project: string): Promise<{ designId: string; slug: string; looks: Look[] }[]>;
  getPost(id: string): Promise<Post | null>;
  setForkedFrom(id: string, from: ForkRef | null): Promise<Post | null>;
  findPost(designId: string, state: string | null, alternative: string): Promise<Post | null>;
  createPost(input: CreatePostInput): Promise<Post | null>;
  updatePost(id: string, patch: UpdatePostInput): Promise<Post | null>;
  removePost(id: string): Promise<boolean>;
  // Both rewrite the latest version, so both expect it to still be `version`
  // (null otherwise, or when the post is missing). Amend replaces it in place;
  // withdraw deletes it and makes the version before it current again, with
  // `instances` (what that version renders with now), or removes the alternative
  // when it had no other ({ post: null }). The alternative's comments stay, on the design.
  amendPost(id: string, version: number, patch: AmendPostInput): Promise<Post | null>;
  // On an alternative's latest version, if its first page has no poster yet. Touches nothing else:
  // not the version, not when it was updated, so it reads as nothing having happened.
  setPosterOnce(
    id: string,
    version: number,
    poster: string,
    mode?: Mode,
    system?: number,
    knobs?: string,
    rewrites?: number,
  ): Promise<boolean>;
  withdrawVersion(
    id: string,
    version: number,
    instances: Instance[],
  ): Promise<{ post: Post | null } | null>;
  // Accepting pins `acceptedVersion` (default: the current version); any other
  // status clears it.
  setPostStatus(id: string, status: PostStatus, acceptedVersion?: number): Promise<Post | null>;
  // Every render of the design changed under the same version numbers.
  bumpRewrites(designId: string): Promise<void>;
  // Archives it as it was before, date and reason included: the Undo of a restore.
  setPostArchived(id: string, archivedAt: string, reason: string | null): Promise<Post | null>;
  setVersionHidden(id: string, version: number, hidden: boolean): Promise<Post | null>;
  // Gone for good, so the caller has checked nothing points at them. Never the latest.
  deleteOldVersions(id: string, versions: number[]): Promise<Post | null>;
  setPostReason(id: string, reason: string | null): Promise<Post | null>;
  setPostStayed(id: string, version: number): Promise<Post | null>;

  // One project's alternative statuses and reply times, for the decision log.
  listDecisionSources(project: string): Promise<DecisionSources>;

  listComments(query: CommentQuery): Promise<Comment[]>;
  // A design's newest replies whose payload holds one of `contains`, newest first, at most
  // `limit`: what an open follow-up is read from without loading the whole thread.
  latestReplies(designId: string, contains: string[], limit: number): Promise<Comment[]>;
  createComment(input: CreateCommentInput): Promise<Comment | null>;
  removeComment(id: string): Promise<Comment | null>;
  commitReply(input: CommitReplyInput): Promise<Comment | null>;

  // Assets. putAsset evicts to stay under MAX_WORKSPACE_ASSET_BYTES (see
  // selectEvictions) and returns null only if the session is missing.
  putAsset(input: CreateAssetInput): Promise<Asset | null>;
  getAsset(id: string): Promise<Asset | null>;
  // Bump lastAccessedAt (called when bytes are served), keeping live assets warm.
  touchAsset(id: string): Promise<void>;
  listAssets(sessionId: string): Promise<Asset[]>;
  removeAsset(id: string): Promise<boolean>;
  // Whether any live surface (current or historical version) references this
  // asset id. Drives the optimistic-read wait and reference-aware deletion.
  isAssetReferenced(id: string): Promise<boolean>;
}

// The slice of a Durable Object's `SqlStorage` that SqlStore actually uses.
// Declared here as a plain interface (rather than leaning on the ambient
// Cloudflare global) so the SAME SqlStore runs on the DO and on Node's
// node:sqlite via a thin adapter, and both the node and workers typecheck
// programs resolve it the same way. A real DO `SqlStorage` is structurally
// assignable to this narrower shape.
export type SqlStorageValue = ArrayBuffer | string | number | null;
export interface SqlStorageCursor {
  toArray(): Record<string, SqlStorageValue>[];
  one(): Record<string, SqlStorageValue>;
}
export interface SqlStorage {
  exec(query: string, ...bindings: SqlStorageValue[]): SqlStorageCursor;
  // Runs fn atomically. Optional: a Durable Object already commits the
  // synchronous writes of one event as a unit, so its SqlStorage omits it.
  transactionSync?<T>(fn: () => T): T;
}

// A surface as overviews read it, stored beside its body so that listing a
// project never reads the bodies, which hold nearly all of a workspace's bytes.
// `marked` says the html has instances or swaps, the two things an overview must
// read the body to resolve.
export interface SurfaceHead {
  kind: Surface["kind"];
  poster?: string;
  posterMode?: Mode;
  posterSystem?: number;
  posterKnobs?: string;
  marked?: boolean;
}

// An alternative as overviews read it; a full Post reads as one too.
export type PostHead = Omit<Post, "surfaces" | "history"> & {
  surfaces: SurfaceHead[];
  history: { version: number; surfaces: SurfaceHead[] }[];
};

// Where a version was copied to.
export interface LiveCopy {
  design: string;
  state: string | null;
  alternative: string;
  copiedFrom: CopyRef;
}

export const HISTORY_LIMIT = 20;

// "user" is the reserved trust label for genuine human comments. A session
// agent with that name could otherwise have its programmatic comments delivered
// as user feedback, so the store normalizes it when creating sessions.
export function reservedAgent(name: string): string {
  return name === "user" ? "agent" : name;
}

// SQLite terminates a TEXT value at the first included NUL byte. A NUL has no
// place in a title/comment/label anyway, so stored text is stripped of it
// (removing the byte, not truncating). Returns the input untouched when there's
// nothing to strip, so the common path is free.
const NUL_CHAR = String.fromCharCode(0);
export function stripNul<T extends string | null | undefined>(s: T): T {
  return (typeof s === "string" && s.includes(NUL_CHAR) ? s.replaceAll(NUL_CHAR, "") : s) as T;
}

// Per-asset upload cap (enforced at the HTTP/MCP edge → 413) and the workspace-wide
// budget the store evicts down to. One Durable Object holds the whole workspace, so
// the budget sits well under its ~10 GB SQLite ceiling.
export const MAX_ASSET_BYTES = 5 * 1024 * 1024;
// What the user may attach to a write-in or a comment: raster formats a model can
// read. SVG is active content, so it is never attachable.
export const ATTACHABLE_IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
export const MAX_ASK_IMAGES = 6;
export const MAX_WORKSPACE_ASSET_BYTES = 2 * 1024 * 1024 * 1024;

// Short, unguessable id: 8 random bytes (64 bits) as 11 url-safe base64 chars.
// These double as bearer capabilities: in publicRead mode `/s/:id` and
// `/api/designs/:id` are reachable without the workspace token, so the id IS the
// share secret and must resist enumeration. btoa is a global in both Node and
// Workers.
export const newId = () => {
  let id = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(8))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  // Ids are used as CLI positional args and path segments. A leading "-" or
  // "_" makes node:util parseArgs treat them as options, so swap a leading
  // separator for an alphanumeric.
  if (id[0] === "-" || id[0] === "_") id = "0" + id.slice(1);
  return id;
};

// Content-addressed asset id: the lowercase hex SHA-256 of the bytes. Because
// it depends only on the content, an agent can derive `/a/:id` from the bytes
// alone — no upload round-trip — and write the URL into a surface before (or
// while) the upload lands. Identical uploads collapse to one stored blob.
export async function hashAssetId(data: Uint8Array): Promise<string> {
  // Copy into a fresh ArrayBuffer-backed view: digest wants a definite
  // ArrayBuffer, and this also avoids the SharedArrayBuffer-backed lib type.
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(data));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Assign a stable id to every surface that lacks one, preserving existing ids.
export function normalizeSurfaceIds(surfaces: Surface[]): Surface[] {
  return surfaces.map((s) => (s.id ? s : { ...s, id: newId() }));
}

// Fallback project for sessions that never declared one (bare `curl` publishes).
export const DEFAULT_PROJECT = "workspace";
export const DEFAULT_ALTERNATIVE = "default";

// Stable, url-safe slug derived from a title. Empty input yields "design" so a
// slug is never the empty string.
export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "design";
}

// Last path segment of a working directory, for sessions that never declared a
// project. Handles both separators so a Windows cwd resolves the same way.
export function projectFromCwd(cwd: string | null | undefined): string | null {
  if (!cwd) return null;
  const parts = cwd.split(/[/\\]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : null;
}

export const htmlSurface = (html: string, kits?: unknown): HtmlSurface => ({
  kind: "html",
  html,
  ...(Array.isArray(kits) && kits.length > 0
    ? { kits: kits.filter((k) => typeof k === "string") }
    : {}),
});

// An open ask is one no reply has answered yet: a write-in or a comment alone
// answers it too ("Neither, because…").
export const askAnswered = (a: Pick<Ask, "answer" | "other" | "comment">): boolean =>
  a.answer !== undefined || a.other !== undefined || a.comment !== undefined;
export const openAsks = (design: Pick<Design, "asks">): Ask[] =>
  design.asks.filter((a) => !askAnswered(a) && !a.dismissed);

// Questions an agent asked that wait on the user. The built-in "Which alternative?"
// is not one: no agent is waiting on it, and being shown several designs owes
// nobody an answer.
export const openCount = (design: Pick<Design, "asks">): number => openAsks(design).length;

// How many of the open asks the user's unsent draft already speaks for (a
// pick, a write-in or a comment), so a design's view can say a started one is "draft 2/4";
// null when there is no draft. A count only: the draft's content stays private.
export function draftedCount(design: Pick<Design, "asks" | "draft">): number | null {
  if (!design.draft) return null;
  return openAsks(design).filter((a) => draftSpeaksFor(design, a.id)).length;
}

// Whether the unsent draft speaks for one ask: answered by the user, heard by no agent.
export function draftSpeaksFor(design: Pick<Design, "draft">, id: string): boolean {
  const d = design.draft;
  if (!d) return false;
  const a = d.answers[id];
  const picked = Array.isArray(a) ? a.length > 0 : a !== undefined;
  return picked || d.others?.[id] !== undefined || d.askComments?.[id] !== undefined;
}

// The viewer's built-in "Which alternative?" for alternatives no agent ask binds: `alternative`
// design-wide, `alternative:<state>` per state. Never stored; synthesized from the
// alternatives so a reply answering it validates, flips and reads like any ask. An
// option's id is the alternative name, so the viewer needs no id mapping.
export const BUILTIN_ASK_ID = "alternative";

export function builtinAsk(
  design: Pick<Design, "states" | "kind">,
  posts: Pick<Post, "state" | "alternative">[],
  id: string,
): Ask | undefined {
  // A screen or a component holds what ships: there is nothing on it to choose.
  if (design.kind !== "idea") return undefined;
  let state: string | null = null;
  if (id !== BUILTIN_ASK_ID) {
    if (!id.startsWith(`${BUILTIN_ASK_ID}:`)) return undefined;
    state = id.slice(BUILTIN_ASK_ID.length + 1);
    if (!design.states.includes(state)) return undefined;
  }
  const names = [
    ...new Set(posts.filter((p) => state === null || p.state === state).map((p) => p.alternative)),
  ];
  if (names.length === 0) return undefined;
  return {
    id,
    text: "Which alternative?",
    scope: state === null ? "design" : "state",
    ...(state === null ? {} : { state }),
    options: names.map((v) => ({ id: v, label: v, alternative: v })),
    at: "",
  };
}

// Per-project rollup for the projects list. Pure, so every store agrees on
// what "open" and "lastActiveAt" mean.
export function summarizeProjects(designs: Design[], sessions: Session[]): ProjectSummary[] {
  const byProject = new Map<string, Design[]>();
  for (const m of designs) {
    const list = byProject.get(m.project);
    if (list) list.push(m);
    else byProject.set(m.project, [m]);
  }
  const sessionCounts = new Map<string, number>();
  const sessionActive = new Map<string, string>();
  for (const s of sessions) {
    const name = s.project ?? projectFromCwd(s.cwd) ?? DEFAULT_PROJECT;
    sessionCounts.set(name, (sessionCounts.get(name) ?? 0) + 1);
    const prev = sessionActive.get(name);
    if (!prev || s.lastActiveAt > prev) sessionActive.set(name, s.lastActiveAt);
  }
  const names = new Set([...byProject.keys(), ...sessionCounts.keys()]);
  return [...names]
    .map((name) => {
      const list = byProject.get(name) ?? [];
      const lastDesign = list.reduce((max, m) => (m.updatedAt > max ? m.updatedAt : max), "");
      return {
        name,
        designs: list.length,
        open: list.reduce((n, m) => n + openCount(m), 0),
        lastActiveAt: [lastDesign, sessionActive.get(name) ?? ""].sort().pop() ?? "",
        sessions: sessionCounts.get(name) ?? 0,
      };
    })
    .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
}

// The combined byte weight of a post's surfaces, for size limits. image
// surfaces are tiny refs — the asset bytes they point at are bounded separately
// by MAX_ASSET_BYTES, not this post cap.
export function surfacesByteLength(surfaces: Surface[]): number {
  let n = 0;
  for (const p of surfaces) {
    if (p.kind === "html") n += p.html.length + (p.poster?.length ?? 0);
    else if (p.kind === "diff") {
      n += p.patch?.length ?? 0;
      for (const f of p.files ?? []) n += f.before.length + f.after.length;
    } else if (p.kind === "image") {
      n += p.assetId.length + (p.alt?.length ?? 0) + (p.caption?.length ?? 0);
    } else if (p.kind === "markdown") {
      n += p.markdown.length;
    } else if (p.kind === "terminal") {
      n += p.text.length + (p.title?.length ?? 0);
    } else if (p.kind === "mermaid") {
      n += p.mermaid.length;
    } else if (p.kind === "json") {
      n += JSON.stringify(p.data).length;
    } else {
      n +=
        p.code.length + (p.language?.length ?? 0) + (p.title?.length ?? 0) + (p.lineStart ? 4 : 0);
    }
  }
  return n;
}

// Collect the asset ids an ordered surfaces list references (image surfaces
// and html posters).
// Used to keep referenced assets out of eviction's first wave. Assets included
// by raw URL inside html markup are invisible here — touch-on-serve keeps those
// warm instead.
export function collectAssetIds(surfaces: Surface[], out: Set<string>): void {
  for (const p of surfaces) {
    if (p.kind === "image") out.add(p.assetId);
    else if (p.kind === "html" && p.poster) out.add(p.poster);
  }
}

// The images a draft, a reply or a sent ask carries (all keep the user's
// attachments in otherImages / askCommentImages).
export function collectAttachedIds(
  holder: { otherImages?: unknown; askCommentImages?: unknown } | null | undefined,
  out: Set<string>,
): void {
  for (const map of [holder?.otherImages, holder?.askCommentImages]) {
    if (!map || typeof map !== "object") continue;
    for (const ids of Array.isArray(map) ? [map] : Object.values(map)) {
      if (Array.isArray(ids)) for (const id of ids) if (typeof id === "string") out.add(id);
    }
  }
}

export interface EvictionCandidate {
  id: string;
  byteLength: number;
  lastAccessedAt: string;
  referenced: boolean;
}

// Pick the assets to evict so `incomingBytes` fits under `budget`. Oldest
// (lastAccessedAt) first, but unreferenced assets go before referenced ones —
// a live instance is only evicted as a last resort, once unreferenced candidates
// are exhausted. Returns the ids to remove (possibly empty).
export function selectEvictions(
  candidates: EvictionCandidate[],
  incomingBytes: number,
  budget: number,
): string[] {
  let total = candidates.reduce((sum, c) => sum + c.byteLength, 0);
  if (total + incomingBytes <= budget) return [];
  const order = [...candidates].sort((a, b) => {
    if (a.referenced !== b.referenced) return a.referenced ? 1 : -1;
    return a.lastAccessedAt.localeCompare(b.lastAccessedAt);
  });
  const evict: string[] = [];
  for (const c of order) {
    if (total + incomingBytes <= budget) break;
    evict.push(c.id);
    total -= c.byteLength;
  }
  return evict;
}
