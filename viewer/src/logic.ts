// Pure rules behind the design screen — no DOM, no signals.

import {
  type Ask,
  type AskAnswer,
  type AskOption,
  askAnswered,
  BUILTIN_ASK_ID,
  type FlowStep,
  isLive,
  type KnobConfig,
  type KnobValue,
  type Knobs,
  type DesignEdit,
  type DesignKind,
  type PartComment,
  type Reply,
  sameScreen,
  tunedCount,
  type TunedOn,
} from "../../server/types.ts";
import {
  inheritsFrom,
  knobDefault,
  knobPart,
  resolveKnobs,
  type KnobContext,
} from "../../server/knobValues.ts";
export { inheritsFrom, knobDefault, knobPart, resolveKnobs, type KnobContext };
import { choices, explicitKnob } from "../../server/knobs.ts";
import { mainValuesFor } from "../../server/marks.ts";
import { owedStates, type StateOutlineRow } from "../../server/coverage.ts";
import type {
  CommentRow,
  DraftInput,
  HistoryRow,
  DesignDetail,
  TreeNode,
  AlternativeView,
} from "./api.ts";
import { commentText, reactionWhere } from "./reactionRules.ts";

type DesignLike = Pick<DesignDetail, "asks" | "states" | "title" | "knobs">;

export const emptyDraft = (version: number): DraftInput => ({
  version,
  answers: {},
  borrowed: {},
  tunedOn: {},
  comments: [],
  others: {},
  askComments: {},
  otherImages: {},
  askCommentImages: {},
  answerComments: {},
  requests: [],
});

// The asks a draft says something about: a pick, a write-in, a note or a comment on an
// answer.
const draftAsks = (d: DraftInput): Set<string> =>
  new Set([
    ...Object.keys(d.answers),
    ...Object.keys(d.others),
    ...Object.keys(d.askComments),
    ...Object.keys(d.answerComments),
  ]);

export const draftIsEmpty = (d: DraftInput | null): boolean => !d || sendCount(d) === 0;

// Everything one Send carries, as the count on the button. A question counts
// once however it was answered (pick, write-in, note, or a pick with a note).
export const sendCount = (d: DraftInput): number =>
  draftAsks(d).size +
  Object.keys(d.borrowed).length +
  tunedCount(d.tunedOn) +
  d.comments.length +
  d.requests.length +
  (d.text?.trim() ? 1 : 0);

export const answerIds = (a: AskAnswer | undefined): string[] =>
  a === undefined ? [] : Array.isArray(a) ? a : [a];

// A write-in or a note set to this text and these images. They stand
// together: the field is present while either has something (an image alone
// keeps its text as ""), and gone once both are empty.
export function setAskField(
  d: DraftInput,
  askId: string,
  field: "other" | "comment",
  text: string,
  images: string[],
): DraftInput {
  const texts = { ...(field === "other" ? d.others : d.askComments) };
  const imgs = { ...(field === "other" ? d.otherImages : d.askCommentImages) };
  if (text.trim() || images.length) texts[askId] = text;
  else delete texts[askId];
  if (images.length) imgs[askId] = images;
  else delete imgs[askId];
  return field === "other"
    ? { ...d, others: texts, otherImages: imgs }
    : { ...d, askComments: texts, askCommentImages: imgs };
}

// A comment on one answer of a question; blank is none.
export function setAnswerComment(
  d: DraftInput,
  askId: string,
  optionId: string,
  text: string,
): DraftInput {
  const byOption = { ...d.answerComments[askId] };
  if (text.trim()) byOption[optionId] = text;
  else delete byOption[optionId];
  const all = { ...d.answerComments };
  if (Object.keys(byOption).length) all[askId] = byOption;
  else delete all[askId];
  return { ...d, answerComments: all };
}

// Picking an option or "Other…" (option null) in a draft: single asks keep one
// of them, multi asks toggle. A write-in starts empty and only counts once it
// has text, so `otherOpen` is the viewer's "Other is ticked" before that.
export function pickInDraft(
  d: DraftInput,
  ask: Pick<Ask, "id" | "multi">,
  option: string | null,
  otherOpen: boolean,
): { draft: DraftInput; otherOpen: boolean } {
  const answers = { ...d.answers };
  const others = { ...d.others };
  const otherImages = { ...d.otherImages };
  const ids = answerIds(answers[ask.id]);
  let open = otherOpen || others[ask.id] !== undefined;
  if (option === null) {
    if (open && ask.multi) {
      delete others[ask.id];
      delete otherImages[ask.id];
      open = false;
    } else if (!open) {
      if (!ask.multi) delete answers[ask.id];
      open = true;
    }
  } else if (ask.multi) {
    const next = ids.includes(option) ? ids.filter((x) => x !== option) : [...ids, option];
    if (next.length) answers[ask.id] = next;
    else delete answers[ask.id];
  } else {
    answers[ask.id] = option;
    delete others[ask.id];
    delete otherImages[ask.id];
    open = false;
  }
  return { draft: { ...d, answers, others, otherImages }, otherOpen: open };
}

// The alternative question (Q9): design-wide, its options bound to alternatives.
export const isLookAsk = (ask: Ask): boolean =>
  ask.scope === "design" && ask.options.some((o) => o.alternative);

export const lookAsk = (design: Pick<DesignDetail, "asks">): Ask | undefined =>
  design.asks.find(isLookAsk);

// --- the built-in "Which alternative?" ---

// The viewer's own question, not one the agent asked: it says nothing is waiting.
export const isBuiltinAsk = (ask: Pick<Ask, "id">): boolean =>
  ask.id === BUILTIN_ASK_ID || ask.id.startsWith(`${BUILTIN_ASK_ID}:`);

// Keep and Archive sort designs the user may come back to: an answer that is only words
// ("Yes", "No") has no design behind it to keep or let go.
export const drawsAnswer = (o: Pick<AskOption, "alternative" | "set" | "palette">): boolean =>
  !!(o.alternative || o.set || o.palette);

// Asking for more answers, on the question or like one answer: never on the built-in,
// whose answers are the alternatives there are, nor where the agent said they are all.
export const moreAllowed = (ask: Pick<Ask, "id" | "allowMore">): boolean =>
  !isBuiltinAsk(ask) && ask.allowMore !== false;

type AlternativeRow = Pick<AlternativeView, "state" | "alternative" | "status">;

// What the user can still choose between in a state: its live alternatives.
export const liveAlternatives = (
  alternatives: AlternativeRow[],
  state: string | null,
): string[] => [
  ...new Set(
    alternatives.filter((v) => v.state === state && isLive(v.status)).map((v) => v.alternative),
  ),
];

// Retired: Focus no longer auto-pops a synthetic "Which alternative?" panel.
// Ideas use Main / Keep / Delete marks directly on frames, sheets, and knob panels;
// agents still ask explicit questions whenever they want a structured answer.
export function builtinAsks(
  _design: Pick<DesignDetail, "asks" | "states" | "kind"> & { archivedAt?: string | null },
  _alternatives: AlternativeRow[],
): Ask[] {
  return [];
}

// The latest version any alternative of the design reached.
export const designVersion = (alternatives: Pick<AlternativeView, "version">[]): number =>
  Math.max(1, ...alternatives.map((v) => v.version));

// An alternative as it stood at design version `n`: its newest version not after n.
export function frameVersion(
  alternative: Pick<AlternativeView, "version" | "history">,
  n: number,
): number {
  const versions = alternative.history?.map((h) => h.version) ?? [alternative.version];
  const fit = versions.filter((v) => v <= n);
  return fit.length ? Math.max(...fit) : Math.min(...versions);
}

export const historyRow = (alternative: AlternativeView, version: number): HistoryRow | undefined =>
  alternative.history?.find((h) => h.version === version);

// Every state an ask is shown on, in the design's order: its own state; each
// state holding its part; a design-wide ask, the states it said its answers show on,
// else, when it picks between alternatives, each state with one of those alternatives,
// else every state.
export function askStates(
  ask: Ask,
  design: Pick<DesignDetail, "states" | "parts">,
  alternatives: Pick<AlternativeView, "state" | "alternative">[],
): (string | null)[] {
  const all: (string | null)[] = design.states.length ? design.states : [null];
  if (ask.scope === "state" && ask.state !== undefined) {
    return all.includes(ask.state) ? [ask.state] : all.slice(0, 1);
  }
  if (ask.scope === "part" && ask.part) {
    const holding = all.filter(
      (s) =>
        design.parts.find((p) => p.state === s)?.parts.some((p) => p.name === ask.part) ?? false,
    );
    if (holding.length) return holding;
    return ask.state !== undefined && all.includes(ask.state) ? [ask.state] : all.slice(0, 1);
  }
  // Said by the agent, so the question waits there instead of over every state.
  const about = all.filter((s) => s !== null && (ask.states ?? []).includes(s));
  if (about.length) return about;
  const named = new Set(ask.options.flatMap((o) => (o.alternative ? [o.alternative] : [])));
  if (named.size) {
    const having = all.filter((s) =>
      alternatives.some((v) => v.state === s && named.has(v.alternative)),
    );
    if (having.length) return having;
  }
  return all;
}

// The states a design-wide ask declared its answers can be seen on, without any
// the design has since lost. Empty means it never said, so every state will do.
export const askAbout = (ask: Ask, design: Pick<DesignDetail, "states">): string[] =>
  (ask.states ?? []).filter((st) => design.states.includes(st));

// The state an ask shows on: the one on stage if the ask is about it, else the
// first it declared; its own, else the first state holding its part.
export function askState(
  ask: Ask,
  design: Pick<DesignDetail, "states" | "parts">,
  active: string | null,
): string | null {
  const about = askAbout(ask, design);
  if (about.length) return active !== null && about.includes(active) ? active : about[0];
  if (ask.scope === "state" && ask.state !== undefined) return ask.state;
  if (ask.scope === "part" && ask.part) {
    const has = (s: string | null) =>
      design.parts.find((p) => p.state === s)?.parts.some((p) => p.name === ask.part) ?? false;
    if (has(active)) return active;
    const first = design.parts.find((p) => p.parts.some((x) => x.name === ask.part));
    if (first) return first.state;
  }
  return active ?? design.states[0] ?? null;
}

// A part's name is an identifier the agent chose; with no label of its own it still
// has to read as a word to the person looking at it: hero-title is "Hero title".
export const spokenName = (name: string): string => {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_.]+/g, " ")
    .trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : name;
};

// Agents write an option as its name, a colon, then what it means. Referring back to
// one needs only the name. A colon inside a word, as in 10:30, isn't that.
export function shortLabel(label: string): string {
  const at = label.indexOf(": ");
  return at > 0 ? label.slice(0, at) : label;
}

export function partLabel(design: Pick<DesignDetail, "parts">, name: string): string {
  for (const s of design.parts) {
    const p = s.parts.find((x) => x.name === name);
    if (p?.label) return p.label;
  }
  return spokenName(name);
}

// The question's heading in the panel ("Alternative", "Trim", "Versions open").
export function askName(ask: Ask, design: Pick<DesignDetail, "parts">): string {
  if (isLookAsk(ask)) return "Alternative";
  if (ask.scope === "part" && ask.part) return partLabel(design, ask.part);
  if (ask.scope === "state" && ask.state) return ask.state;
  return "Question";
}

// The same topic, lowercased, as the reply summary names it.
function askTopic(ask: Ask): string {
  if (isLookAsk(ask)) return "alternative";
  if (ask.scope === "part" && ask.part) return ask.part;
  if (ask.scope === "state" && ask.state) return ask.state.toLowerCase();
  return "answer";
}

// An answer to no stored ask is a built-in one, named like the ask it stood for.
function builtinTopic(id: string): string {
  if (id === BUILTIN_ASK_ID) return "alternative";
  if (id.startsWith(`${BUILTIN_ASK_ID}:`)) return id.slice(BUILTIN_ASK_ID.length + 1).toLowerCase();
  return id;
}

export interface MixOption {
  part: string;
  alternative: string;
}

// What the user already chose, so Mix can never contradict it. A borrow brings
// a part over whole, with every dimension its look varies on, so:
// - an answered part ask decides its part;
// - an answered design- or state-wide ask whose pick sets a part knob
//   ("notes.tone") decides that part, and a tuned part knob does too;
// - picks or tuning on global knobs are no conflict: knobs apply to every look
//   alike;
// - an answer in words (a pick with no `set`, or an Other… write-in) may touch
//   any part and the viewer cannot see which, so it closes Mix in its scope
//   (every state for a design-wide ask).
// A decided part is never offered, and a borrow made before the choice is
// dropped (`pruneMix`). The alternative question is borrowing's own input and counts for nothing.
export interface MixSettled {
  decided: { part: string; state: string | null }[];
  // States Mix is closed in; null closes every state.
  closed: (string | null)[];
}
export function mixSettled(
  asks: Ask[],
  answers: Record<string, AskAnswer>,
  others: Record<string, string> = {},
  tuned: Record<string, KnobValue> = {},
): MixSettled {
  const out: MixSettled = { decided: [], closed: [] };
  for (const path of Object.keys(tuned)) {
    const part = knobPart(path);
    if (part !== null) out.decided.push({ part, state: null });
  }
  for (const ask of asks) {
    if (ask.options.some((o) => o.alternative)) continue;
    const state = ask.scope === "design" ? null : (ask.state ?? null);
    const said = answers[ask.id] !== undefined || others[ask.id] !== undefined;
    if (ask.scope === "part") {
      if (said && ask.part) out.decided.push({ part: ask.part, state });
      continue;
    }
    let worded = others[ask.id] !== undefined;
    for (const id of answerIds(answers[ask.id])) {
      const paths = Object.keys(ask.options.find((o) => o.id === id)?.set ?? {});
      if (!paths.length) worded = true;
      for (const path of paths) {
        const part = knobPart(path);
        if (part !== null) out.decided.push({ part, state });
      }
    }
    if (worded) out.closed.push(state);
  }
  return out;
}

const inScope = (scope: string | null, state: string | null) => scope === null || scope === state;

// Whether Mix may offer `part` in `state`.
export const mixAllowed = (settled: MixSettled, part: string, state: string | null): boolean =>
  !settled.closed.some((c) => inScope(c, state)) &&
  !settled.decided.some((d) => d.part === part && inScope(d.state, state));

// The borrows still allowed. A borrow names no state, so it goes once any state
// showing the part forbids it; `statesOf` lists the states that show a part.
export function pruneMix(
  mix: Record<string, string>,
  settled: MixSettled,
  statesOf: (part: string) => (string | null)[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [part, alternative] of Object.entries(mix)) {
    const states = statesOf(part);
    if ((states.length ? states : [null]).every((st) => mixAllowed(settled, part, st)))
      out[part] = alternative;
  }
  return out;
}

// Which answer took a borrow of `part` away, so the viewer can say so: the
// first ask whose answer alone forbids it, or null when a tuned value did.
export function mixDropCause(
  asks: Ask[],
  answers: Record<string, AskAnswer>,
  others: Record<string, string>,
  part: string,
  statesOf: (part: string) => (string | null)[],
): Ask | null {
  for (const ask of asks) {
    const alone = mixSettled([ask], answers, others);
    if (!(part in pruneMix({ [part]: "" }, alone, statesOf))) return ask;
  }
  return null;
}

// A part this close to the frame's own size is the whole composition, not a
// piece of it: borrowing it would swap the look.
const WHOLE_FRAME = 0.9;
function wrapsFrame(report: PartsReport, name: string): boolean {
  return report.parts.some(
    (p) =>
      p.name === name &&
      p.box.w >= report.width * WHOLE_FRAME &&
      p.box.h >= report.height * WHOLE_FRAME,
  );
}

// Mix (D6): borrow a part from another look. A part qualifies when another
// look renders it differently from the picked one in the same state; each such
// look is one option. Nothing to mix until a look is picked, and never what the
// user already chose (`mixSettled`) or a part that wraps either whole frame.
//
// "Differently" is judged from what the frames report (the viewer never holds
// the html of a sandboxed surface): the part's instances, labels and sizes. A
// restyle that keeps every box the same size is not seen as a difference, and
// a frame that has not reported yet offers nothing until it does.
export function mixOptions(
  design: Pick<DesignDetail, "asks" | "states">,
  alternatives: Pick<AlternativeView, "state" | "alternative" | "status" | "parts">[],
  look: string | null,
  reportOf: (state: string | null, alternative: string) => PartsReport | undefined,
  settled: MixSettled = { decided: [], closed: [] },
): MixOption[] {
  const ask = lookAsk(design);
  if (!ask || !look) return [];
  const looks = ask.options.flatMap((o) => (o.alternative ? [o.alternative] : []));
  const out: MixOption[] = [];
  const seen = new Set<string>();
  for (const state of design.states.length ? design.states : [null]) {
    const inState = alternatives.filter(
      (v) => v.state === state && isLive(v.status) && looks.includes(v.alternative),
    );
    const picked = inState.find((v) => v.alternative === look);
    const mine = reportOf(state, look);
    if (!picked || !mine) continue;
    for (const part of picked.parts) {
      const base = partShape(mine, part);
      if (base === undefined || !mixAllowed(settled, part, state) || wrapsFrame(mine, part))
        continue;
      for (const v of inState) {
        const key = `${part}\u0000${v.alternative}`;
        if (v === picked || seen.has(key) || !v.parts.includes(part)) continue;
        const donor = reportOf(state, v.alternative);
        if (!donor || wrapsFrame(donor, part)) continue;
        const other = partShape(donor, part);
        if (other === undefined || other === base) continue;
        seen.add(key);
        out.push({ part, alternative: v.alternative });
      }
    }
  }
  return out;
}

// A part as a frame draws it, reduced to what can be compared across looks:
// how many instances, their labels, and their sizes to the pixel.
function partShape(report: PartsReport | undefined, name: string): string | undefined {
  if (!report) return undefined;
  return report.parts
    .filter((p) => p.name === name)
    .map((p) => `${p.label}:${Math.round(p.box.w)}x${Math.round(p.box.h)}:${p.visible ? 1 : 0}`)
    .sort()
    .join("|");
}

const optionLabels = (ask: Ask, answer: AskAnswer): string =>
  answerIds(answer)
    .map((id) => ask.options.find((o) => o.id === id)?.label ?? id)
    .map((l) => l.toLowerCase())
    .join(" + ");

function fmtValue(v: KnobValue): string {
  if (typeof v === "boolean") return v ? "on" : "off";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

// One Send as a line in the thread: "Sent · Which alternative? quiet · trim below · body from dark".
export function summarizeReply(
  reply: Pick<
    Reply,
    | "answers"
    | "borrowed"
    | "tuned"
    | "tunedOn"
    | "comments"
    | "text"
    | "verdict"
    | "others"
    | "askComments"
    | "answerComments"
  >,
  design: Pick<DesignDetail, "asks">,
): string {
  const parts: string[] = [];
  for (const ask of design.asks) {
    const answer = reply.answers[ask.id];
    const other = reply.others?.[ask.id];
    const said = [
      answer !== undefined ? optionLabels(ask, answer) : "",
      other !== undefined ? (other ? `“${other}”` : "an image") : "",
    ].filter(Boolean);
    if (said.length) parts.push(`${askTopic(ask)} ${said.join(" + ")}`);
    else if (
      reply.askComments?.[ask.id] !== undefined ||
      reply.answerComments?.[ask.id] !== undefined
    )
      parts.push(`${askTopic(ask)} noted`);
  }
  for (const [id, answer] of Object.entries(reply.answers)) {
    if (!design.asks.some((a) => a.id === id))
      parts.push(`${builtinTopic(id)} ${answerIds(answer).join(" + ")}`);
  }
  const borrowed = Object.entries(reply.borrowed).map(([part, v]) => `${part} from ${v}`);
  if (borrowed.length) parts.push(borrowed.join(", "));
  const tunedLine = (values: Record<string, KnobValue>) =>
    Object.entries(values)
      .map(([k, v]) => `${k} ${fmtValue(v)}`)
      .join(", ");
  if (reply.tunedOn) {
    for (const [alternative, values] of Object.entries(reply.tunedOn))
      if (Object.keys(values).length) parts.push(`${alternative} tuned ${tunedLine(values)}`);
  } else if (Object.keys(reply.tuned).length) parts.push(`tuned ${tunedLine(reply.tuned)}`);
  const reacted = reply.comments.filter((c) => c.reaction).length;
  const borrows = reply.comments.filter((c) => c.borrow).length;
  const n = reply.comments.length - reacted - borrows;
  if (n) parts.push(`${n} comment${n === 1 ? "" : "s"}`);
  if (reacted) parts.push(`${reacted} reaction${reacted === 1 ? "" : "s"}`);
  if (borrows) parts.push(borrows === 1 ? "a borrow" : `${borrows} borrows`);
  if (reply.verdict) parts.push(`${reply.verdict.kind} ${reply.verdict.alternative}`);
  if (reply.text) parts.push(`“${reply.text}”`);
  return parts.length ? `Sent · ${parts.join(" · ")}` : "Sent";
}

// Q6: a draft made on an older version moves to the new one. Picks whose ask
// and options still exist carry over; the rest are dropped and flagged.
export function carryOver(
  draft: DraftInput,
  design: Pick<DesignDetail, "asks" | "knobs">,
  alternatives: Pick<AlternativeView, "alternative" | "parts" | "knobs">[],
  toVersion: number,
): { draft: DraftInput; flagged: string[] } {
  const names = new Set(alternatives.map((v) => v.alternative));
  const answers: Record<string, AskAnswer> = {};
  const flagged: string[] = [];
  const known = <T>(byAsk: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(byAsk).filter(([id]) => design.asks.some((a) => a.id === id)),
    );
  for (const [id, answer] of Object.entries(draft.answers)) {
    const ask = design.asks.find((a) => a.id === id);
    const ok =
      ask !== undefined &&
      answerIds(answer).every((oid) => {
        const opt = ask.options.find((o) => o.id === oid);
        return opt !== undefined && (!opt.alternative || names.has(opt.alternative));
      });
    if (ok) answers[id] = answer;
    else flagged.push(id);
  }
  const mix: Record<string, string> = {};
  for (const [part, alternative] of Object.entries(draft.borrowed)) {
    if (alternatives.some((v) => v.alternative === alternative && v.parts.includes(part)))
      mix[part] = alternative;
  }
  const tunedOn: TunedOn = {};
  for (const [alternative, values] of Object.entries(draft.tunedOn)) {
    const own = alternatives.filter((v) => v.alternative === alternative);
    const paths = new Set([
      ...Object.keys(design.knobs),
      ...own.flatMap((v) => Object.keys(v.knobs ?? {})),
    ]);
    const kept = Object.fromEntries(Object.entries(values).filter(([k]) => paths.has(k)));
    if (own.length && Object.keys(kept).length) tunedOn[alternative] = kept;
  }
  // Words the user wrote outlive the part or alternative they were written on: the
  // comment still names both, so it can go out with the Send rather than vanish.
  const comments = draft.comments;
  return {
    draft: {
      version: toVersion,
      answers,
      borrowed: mix,
      tunedOn,
      comments,
      others: known(draft.others),
      askComments: known(draft.askComments),
      otherImages: known(draft.otherImages),
      askCommentImages: known(draft.askCommentImages),
      answerComments: known(draft.answerComments ?? {}),
      // What was asked for and said stands whatever version came; the server drops a
      // request whose question has gone.
      requests: draft.requests,
      ...(draft.text ? { text: draft.text } : {}),
    },
    flagged,
  };
}

// Hover and click both ask the frame "what part is here?" and the replies come
// back by ref. Only the latest hover counts (an older one is stale motion); every
// click and every mark is answered once.
export function createHitRefs() {
  let n = 0;
  let hover = 0;
  const clicks = new Set<number>();
  const marks = new Set<number>();
  return {
    hover(): number {
      hover = ++n;
      return hover;
    },
    click(): number {
      const ref = ++n;
      clicks.add(ref);
      return ref;
    },
    mark(): number {
      const ref = ++n;
      marks.add(ref);
      return ref;
    },
    resolve(ref: unknown): "hover" | "click" | "mark" | null {
      if (typeof ref !== "number") return null;
      if (clicks.delete(ref)) return "click";
      if (marks.delete(ref)) return "mark";
      return ref === hover ? "hover" : null;
    },
    leave() {
      hover = 0;
    },
  };
}

// What a frame reports about its parts, already copied out as plain data.
export interface PartBox {
  name: string;
  label: string;
  box: { x: number; y: number; w: number; h: number };
  visible: boolean;
  // Drawn, with something else of the page over its middle.
  covered?: boolean;
  depth: number;
  order: number;
}
export interface PartsReport {
  version: number;
  parts: PartBox[];
  // The document box (frame width × body height) that mark offsets are
  // normalized against, the same box the bridge's hit-test uses.
  width: number;
  height: number;
  scroll: { x: number; y: number };
  // The document's scroll width: past `width`, the design overflows its frame.
  scrollW: number;
}

// The part an answer changed, from the parts report before and after it took
// effect: first, in document order, a part that appeared, vanished or swapped
// (its visible count changed); else the deepest part whose size changed, so a
// card that grew wins over the column that grew around it. Moves alone don't
// count: everything below a grown part moves with it.
export function changedPart(prev: PartsReport, next: PartsReport): string | null {
  const shown = (r: PartsReport) => {
    const by = new Map<string, PartBox[]>();
    for (const p of r.parts) {
      if (!p.visible) continue;
      const list = by.get(p.name) ?? [];
      list.push(p);
      by.set(p.name, list);
    }
    for (const list of by.values()) list.sort((a, b) => a.order - b.order);
    return by;
  };
  const before = shown(prev);
  const after = shown(next);
  const names = [
    ...new Set([...next.parts, ...prev.parts].sort((a, b) => a.order - b.order).map((p) => p.name)),
  ];
  for (const name of names) {
    if ((before.get(name)?.length ?? 0) !== (after.get(name)?.length ?? 0)) return name;
  }
  let best: { name: string; depth: number } | null = null;
  for (const [name, list] of after) {
    const old = before.get(name) ?? [];
    const grew = list.some(
      (p, i) =>
        Math.abs(p.box.w - (old[i]?.box.w ?? 0)) > 2 ||
        Math.abs(p.box.h - (old[i]?.box.h ?? 0)) > 2,
    );
    const depth = Math.max(...list.map((p) => p.depth));
    if (grew && (!best || depth > best.depth)) best = { name, depth };
  }
  return best?.name ?? null;
}

export const frameKey = (state: string | null, alternative: string) =>
  `${state ?? ""}\u0000${alternative}`;

// A reloading frame keeps its window, so its old document can still report.
export const reportIsCurrent = (loaded: number, reported: unknown): boolean => reported === loaded;

// What the replies sent settled on one frame: its own where it was tuned apart.
export const settledOf = (
  design: Pick<DesignDetail, "settled" | "settledOn">,
  alternative: string | undefined,
): Record<string, KnobValue> =>
  (alternative !== undefined ? design.settledOn?.[alternative] : undefined) ?? design.settled;

// The knob values a frame should show for the draft: declared defaults (a part
// knob inheriting the global it refines), then what was already sent, then the
// frame's accumulated ★ Main knob marks, then answered knob-set options, then the
// frame's own tuned values.
export function draftKnobValues(
  design: Pick<DesignDetail, "asks" | "knobs" | "settled" | "settledOn" | "marks">,
  frame: Pick<AlternativeView, "alternative" | "knobs"> & { state?: string | null },
  draft: DraftInput | null,
): Record<string, KnobValue> {
  const mainMarks = (design.marks ?? []).flatMap((m) =>
    m.kind === "main" && m.alternative !== undefined
      ? [
          {
            state: m.state,
            alternative: m.alternative,
            kind: "main" as const,
            values: m.values,
            at: m.at ?? "",
          },
        ]
      : [],
  );
  const mainVals = mainMarks.length
    ? mainValuesFor(mainMarks, frame.state ?? null, frame.alternative)
    : {};
  return resolveKnobs({
    knobs: { ...design.knobs, ...frame.knobs },
    asks: design.asks,
    answers: draft?.answers ?? {},
    tuned: draft?.tunedOn[frame.alternative] ?? {},
    settled: { ...settledOf(design, frame.alternative), ...mainVals },
  });
}

export interface ThreadRow {
  who: "agent" | "you";
  at: string;
  text: string;
  quote?: string;
  delivered?: boolean;
  ownerGone?: boolean;
  listening?: boolean;
  // A move from a cover's menu or a close: the agent hears it in passing, with nothing to wake for.
  inPassing?: boolean;
  id: string;
  // A reply's comments, each with where it was left ("title · At rest").
  comments?: { where: string; text: string }[];
  // A reply's notes, each under the question it qualifies.
  notes?: { ask: string; text: string }[];
  // The images a reply attached, each under its question.
  images?: { ask: string; ids: string[] }[];
}

export const paragraphQuote = (text: string, max = 48): string =>
  `“${text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text}”`;

// What a comment is on: its part, the words of its paragraph, else the page.
export const commentPlace = (c: Pick<PartComment, "part" | "anchor">): string =>
  c.part ?? (c.anchor?.paragraph ? paragraphQuote(c.anchor.paragraph.text) : "page");

export const commentWhere = (c: Pick<PartComment, "part" | "state" | "anchor">): string =>
  c.state ? `${commentPlace(c)} · ${c.state}` : commentPlace(c);

// The thread (D8): agent publishes (from version history) and the comment log,
// oldest first. An agent's ask or reply right after a publish reads as one row:
// "published #1 · asked 4", or "published Dark #3" over the agent's message. A
// version is named as the version bar names it, with its state when there are several.
export function threadRows(
  comments: CommentRow[],
  alternatives: StepSource[],
  design: Pick<DesignDetail, "asks">,
): ThreadRow[] {
  const states = [...new Set(alternatives.map((v) => v.state))];
  type Event =
    | { kind: "publish"; at: string; label: string; id: string }
    | { kind: "comment"; at: string; c: CommentRow };
  const events: Event[] = [
    ...states.flatMap((state) => {
      const named = alternatives.filter((v) => v.state === state).length > 1;
      return versionSteps(alternatives, state).map((st): Event => ({
        kind: "publish",
        at: st.at,
        label:
          states.length > 1 && state !== null
            ? `${state}, ${versionName(st, named)}`
            : versionName(st, named),
        id: `${state ?? ""}:${st.alternative}@${st.version}`,
      }));
    }),
    ...comments.map((c): Event => ({ kind: "comment", at: c.createdAt, c })),
  ].sort((a, b) => a.at.localeCompare(b.at) || (a.kind === "publish" ? -1 : 1));
  const rows: ThreadRow[] = [];
  let lastPublish: ThreadRow | null = null;
  for (const e of events) {
    if (e.kind === "publish") {
      const row: ThreadRow = {
        who: "agent",
        at: e.at,
        text: `published ${e.label}`,
        id: e.id,
      };
      rows.push(row);
      lastPublish = row;
      continue;
    }
    const c = e.c;
    if (c.author === "user" || c.author === "surface") {
      const reply = c.kind === "reply" ? c.payload : undefined;
      const text = reply?.archived
        ? archivedLine(reply.archived.dismissed.length)
        : reply?.edited
          ? editedLine(reply.edited)
          : reply
            ? summarizeReply(reply, design)
            : c.text || "Sent";
      const row: ThreadRow = {
        who: "you",
        at: c.createdAt,
        text,
        delivered: c.delivered,
        ...(c.ownerGone ? { ownerGone: true } : {}),
        ...(c.listening ? { listening: true } : {}),
        ...(reply?.archived || reply?.edited ? { inPassing: true } : {}),
        id: c.id,
      };
      if (reply?.comments.length) {
        row.comments = reply.comments.map((x) => ({
          where: x.reaction || x.borrow ? reactionWhere(x) : commentWhere(x),
          text: commentText(x),
        }));
      }
      const askOf = (id: string) => design.asks.find((a) => a.id === id);
      const notes = [
        ...Object.entries(reply?.askComments ?? {}).map(([id, text]) => ({
          ask: askOf(id)?.text ?? id,
          text,
        })),
        ...Object.entries(reply?.answerComments ?? {}).flatMap(([id, byOption]) =>
          Object.entries(byOption).map(([optionId, text]) => ({
            ask: `${askOf(id)?.text ?? id} · ${askOf(id)?.options.find((o) => o.id === optionId)?.label ?? optionId}`,
            text,
          })),
        ),
      ].filter((n) => n.text);
      if (notes.length) row.notes = notes;
      const attached = [
        ...Object.entries(reply?.otherImages ?? {}),
        ...Object.entries(reply?.askCommentImages ?? {}),
      ];
      if (attached.length) {
        row.images = attached.map(([id, ids]) => ({
          ask: design.asks.find((a) => a.id === id)?.text ?? id,
          ids,
        }));
      }
      rows.push(row);
      lastPublish = null;
      continue;
    }
    // An agent's message needs no word of its own: the row already says "agent".
    const suffix = c.kind === "ask" ? `asked ${c.text.split("\n").filter(Boolean).length}` : "";
    const quote = c.kind === "ask" ? undefined : c.text;
    if (lastPublish && lastPublish === rows[rows.length - 1]) {
      if (suffix) lastPublish.text += ` · ${suffix}`;
      if (quote) lastPublish.quote = quote;
      lastPublish.at = c.createdAt;
    } else {
      rows.push({ who: "agent", at: c.createdAt, text: suffix, quote, id: c.id });
    }
    lastPublish = null;
  }
  return rows;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  return `${d} days ago`;
}

export const openAsks = (design: Pick<DesignDetail, "asks">): Ask[] =>
  design.asks.filter((a) => !askAnswered(a) && !a.dismissed);

// An archive in the thread: what it left open.
const KIND_NAMES: Record<DesignKind, string> = {
  screen: "Screens",
  component: "Components",
  idea: "Ideas",
};

// A move made from a cover's menu, the spec corrected by hand, the Ready mark, or a grouping from
// when the viewer could make one, as the thread lists it.
export const editedLine = (e: DesignEdit): string =>
  [
    e.kind ? `Moved to ${KIND_NAMES[e.kind]}` : "",
    e.area !== undefined ? (e.area ? `Area ${e.area}` : "Unsorted") : "",
    e.spec?.purpose !== undefined
      ? e.spec.purpose === null
        ? "What it is for cleared"
        : "What it is for edited"
      : "",
    e.spec?.behaviour !== undefined
      ? e.spec.behaviour === null
        ? "How it works cleared"
        : "How it works edited"
      : "",
    e.ready ? (e.ready.ready ? "Marked Ready" : "Ready taken off") : "",
  ]
    .filter(Boolean)
    .join(" · ");

export const archivedLine = (dismissed: number): string =>
  dismissed
    ? `Archived · ${dismissed} ${dismissed === 1 ? "question" : "questions"} left unanswered`
    : "Archived";

// A question the user still owes: open on the server and not answered in the
// draft. A write-in with text or a note alone answers it.
export const unanswered = (design: DesignLike, draft: DraftInput | null): Ask[] =>
  openAsks(design).filter(
    (a) =>
      !answerIds(draft?.answers[a.id]).length &&
      draft?.others[a.id] === undefined &&
      draft?.askComments[a.id] === undefined,
  );

// The box a part occupies in a frame's document: its deepest visible instance.
export function partBox(
  report: Pick<PartsReport, "parts"> | undefined,
  name: string | null | undefined,
) {
  if (!report || !name) return undefined;
  return report.parts
    .filter((p) => p.name === name && p.visible)
    .sort((a, b) => b.depth - a.depth || a.order - b.order)[0]?.box;
}

// --- Tune (D4): which knob value is in force, and where a change lands ---

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const discrete = (cfg: KnobConfig): boolean =>
  typeof cfg === "boolean" ||
  (typeof cfg === "object" &&
    !Array.isArray(cfg) &&
    (cfg.type === "select" || cfg.type === "toggle"));

// A discrete knob an ask already decides (every option sets exactly this knob):
// moving it answers the ask instead of adding a second, competing value.
export function knobAsk(path: string, knobs: Knobs, asks: Ask[]): Ask | undefined {
  const cfg = knobs[path];
  if (cfg === undefined || !discrete(cfg)) return undefined;
  return asks.find(
    (a) =>
      !a.multi &&
      a.options.length > 0 &&
      a.options.every((o) => o.set && Object.keys(o.set).length === 1 && path in o.set),
  );
}

// The value a knob shows when the user has not tuned it: what an answer set,
// or the global it inherits, or its declared default.
export function untunedValue(path: string, ctx: KnobContext): KnobValue | undefined {
  const tuned = { ...ctx.tuned };
  delete tuned[path];
  return resolveKnobs({ ...ctx, tuned })[path];
}

// --- Looks: a frame's knob values under a name ---

// What a look of this frame stores: the declared knobs it shows apart from their
// defaults, whatever set them (tuning, an answer, an earlier reply).
export function lookValues(ctx: KnobContext, declared: Set<string>): Record<string, KnobValue> {
  const now = resolveKnobs(ctx);
  const base = resolveKnobs({ ...ctx, answers: {}, tuned: {}, settled: {} });
  const out: Record<string, KnobValue> = {};
  for (const [path, value] of Object.entries(now)) {
    if (declared.has(path) && !same(value, base[path])) out[path] = value;
  }
  return out;
}

// A frame's tuned values once it takes a look: the look's knobs over its own, and a
// value back at what the frame shows untuned is no tune at all.
export function tunedWithLook(
  ctx: KnobContext,
  values: Record<string, KnobValue>,
): Record<string, KnobValue> {
  const untuned = resolveKnobs({ ...ctx, tuned: {} });
  const out: Record<string, KnobValue> = {};
  for (const [path, value] of Object.entries({ ...ctx.tuned, ...values })) {
    if (!same(value, untuned[path])) out[path] = value;
  }
  return out;
}

// The frame shows the look already: every knob it sets is at its value.
export const wearsLook = (ctx: KnobContext, values: Record<string, KnobValue>): boolean => {
  const now = resolveKnobs(ctx);
  return Object.entries(values).every(([path, value]) => same(now[path], value));
};

// "marks dots · size 1.6": a look's values, in a line.
export const lookLine = (values: Record<string, KnobValue>): string =>
  Object.entries(values)
    .map(([k, v]) => `${k} ${fmtValue(v)}`)
    .join(" · ");

export type TuneWrite =
  | { kind: "answer"; ask: Ask; option: string }
  | { kind: "tuned"; path: string; value: KnobValue | undefined };

// Where moving a knob lands. A value back at its untuned value removes it, so
// the "N tuned" count and the Tune dot only ever count real changes.
export function tuneWrite(path: string, value: KnobValue, ctx: KnobContext): TuneWrite {
  const ask = knobAsk(path, ctx.knobs, ctx.asks);
  const option = ask?.options.find((o) => same(o.set?.[path], value));
  if (ask && option) return { kind: "answer", ask, option: option.id };
  return {
    kind: "tuned",
    path,
    value: same(value, untunedValue(path, ctx)) ? undefined : value,
  };
}

// --- Choices: named values to pick between, in the panel's one list ---

// A choice knob: a select or an image with two or more options, a colour with options, or a
// part's swaps (a select at the part's name). Tune keeps the rest, the fine values.
export function isChoiceKnob(cfg: KnobConfig): boolean {
  const values = choices(cfg);
  if (!values) return false;
  return explicitKnob(cfg).type === "color" ? values.length > 0 : values.length > 1;
}

// Whether a frame's page reads a knob (server/knobReads.ts), at the version on stage. A
// global knob is read where a part knob refining it is, which follows it until tuned. When
// it can't be told (no reading of that version, a page that could read anything) it is
// read: hiding a knob that works is worse than showing one that doesn't.
export function readsKnob(
  v: Pick<AlternativeView, "reads" | "version">,
  version: number,
  path: string,
  knobs: Knobs,
): boolean {
  const reads = v.reads;
  if (version !== v.version || reads === undefined || reads === "all") return true;
  return reads.some((p) => p === path || inheritsFrom(p, knobs) === path);
}

// What Tune lists: the fine knobs the page reads. Choice knobs leave it where the Choices
// panel stands (not on a phone, whose Tune is its one place for knobs).
export function tuneKnobs(
  knobs: Knobs,
  reads: (path: string) => boolean,
  withChoices: boolean,
): Knobs {
  return Object.fromEntries(
    Object.entries(knobs).filter(
      ([path, cfg]) => reads(path) && (withChoices || !isChoiceKnob(cfg)),
    ),
  );
}

// A Tune group worth listing: knobs to move, a part question, or a part to borrow.
export const tuneListed = (
  c: TuneComponent,
  asks: Pick<Ask, "scope" | "part">[],
  borrowable: (string | null)[],
): boolean =>
  c.paths.length > 0 ||
  borrowable.includes(c.part) ||
  (c.part !== null && asks.some((a) => a.scope === "part" && a.part === c.part));

// The knob values a frame reads and writes, as Tune's knobContext is for the one on stage.
export function frameKnobContext(
  design: Pick<DesignDetail, "asks" | "knobs" | "settled" | "settledOn">,
  v: Pick<AlternativeView, "alternative" | "knobs">,
  draft: DraftInput | null,
): KnobContext {
  return {
    knobs: { ...design.knobs, ...v.knobs },
    asks: design.asks,
    answers: draft?.answers ?? {},
    tuned: draft?.tunedOn[v.alternative] ?? {},
    settled: settledOf(design, v.alternative),
  };
}

export interface ChoiceWrites {
  // A knob a question decides is answered, once, for every frame.
  answer?: { ask: Ask; option: string };
  // Each frame's tuned value for the knob; undefined takes its tune off.
  tuned: { alternative: string; value: KnobValue | undefined }[];
}

// A value picked in the Choices panel holds across the frames that have the knob: written to
// each one's tune, the per-frame model Tune uses, so a value back at a frame's own untuned
// value is no tune there. Where a question decides the knob the pick answers it, and the
// frames' own tunes of it come off, or they would hide the answer.
export function choiceWrites(
  path: string,
  value: KnobValue,
  frames: { alternative: string; ctx: KnobContext }[],
): ChoiceWrites {
  const writes = frames.map((f) => ({ f, w: tuneWrite(path, value, f.ctx) }));
  const answered = writes.find((x) => x.w.kind === "answer")?.w;
  if (answered?.kind === "answer") {
    return {
      answer: { ask: answered.ask, option: answered.option },
      tuned: frames
        .filter((f) => path in f.ctx.tuned)
        .map((f) => ({ alternative: f.alternative, value: undefined })),
    };
  }
  return {
    tuned: writes.map(({ f, w }) => ({
      alternative: f.alternative,
      value: w.kind === "tuned" ? w.value : undefined,
    })),
  };
}

// Which of the panel's groups stand open: every one, being a row of names, unless the user
// folded it.
export const ALTERNATIVES_GROUP = "alternatives";
export function choiceFolds(
  groups: { id: string; isNew: boolean }[],
  own: Record<string, boolean>,
): Record<string, boolean> {
  return Object.fromEntries(groups.map((g) => [g.id, own[g.id] ?? true]));
}

// The components Tune can select: "Look" (the page and its global knobs), then
// each part that has knobs or an ask, in the order the states first show them.
// A part with neither has nothing to tune or answer.
export interface TuneComponent {
  part: string | null;
  label: string;
  paths: string[];
}
export function tuneComponents(
  design: Pick<DesignDetail, "asks" | "parts">,
  knobs: Knobs,
  // Slot paths (a slot's knob is its part's name): tuned under that part.
  slots: string[] = [],
  // Parts another look draws differently: selectable to borrow them.
  borrowable: string[] = [],
): TuneComponent[] {
  const paths = Object.keys(knobs);
  const partOf = (p: string) => (slots.includes(p) ? p : knobPart(p));
  const out: TuneComponent[] = [
    { part: null, label: "Whole design", paths: paths.filter((p) => partOf(p) === null) },
  ];
  const names: string[] = [];
  for (const s of design.parts)
    for (const p of s.parts) if (!names.includes(p.name)) names.push(p.name);
  for (const p of paths) {
    const part = partOf(p);
    if (part !== null && !names.includes(part)) names.push(part);
  }
  for (const name of names) {
    // The slot's swap first, then the part's own knobs.
    const own = paths
      .filter((p) => partOf(p) === name)
      .sort((a, b) => Number(b === name) - Number(a === name));
    const asked = design.asks.some((a) => a.scope === "part" && a.part === name);
    if (own.length || asked || borrowable.includes(name))
      out.push({ part: name, label: partLabel(design, name), paths: own });
  }
  return out;
}

// Tiers, no modes: the Tune tab exists only when the agent gave it something.
// Knobs count where the stage would show them (the design's, or any alternative's in
// the state on stage, so hovering an option never blinks the tab); a marked
// part (or a part ask) counts in any state, as Tune's selector walks parts
// across states and each takes comments.
export function tuneVisible(
  design: Pick<DesignDetail, "knobs" | "parts" | "asks">,
  stateAlternatives: Pick<AlternativeView, "knobs">[],
  // Choice knobs count only where there is no Choices panel to hold them.
  withChoices = true,
): boolean {
  const some = (knobs: Knobs) =>
    Object.values(knobs).some((cfg) => withChoices || !isChoiceKnob(cfg));
  if (some(design.knobs)) return true;
  if (stateAlternatives.some((v) => some(v.knobs ?? {}))) return true;
  if (design.asks.some((a) => a.scope === "part")) return true;
  return design.parts.some((p) => p.parts.length > 0);
}

// Copy hands the agent what was tuned, one `path: value` per line.
export const tunedLines = (tuned: Record<string, KnobValue>): string =>
  Object.entries(tuned)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join("\n");

// Color knobs are drawn by tunekit in this (trusted) document as swatch
// backgrounds; a "color" that is really an image reference would make the
// viewer fetch an agent-chosen URL, so such a value is shown as text instead.
export const safeColor = (v: unknown): boolean =>
  typeof v === "string" && !/(url|image|image-set|element|cross-fade|paint)\s*\(/i.test(v);

// --- pins ---

// A part's question pin sits just past the part box's top-right corner, its
// middle on the box's top edge, so it never covers what the part draws there
// (a right-aligned label runs to that corner). Without room on the right it
// sits above the corner instead.
// `edge` keeps the pin (and, under a finger, its wider hit area) inside the
// overlay, which clips.
export function partPinSpot(
  box: { x: number; y: number; w: number; h: number },
  width: number,
  size = 22,
  edge = 2,
): { x: number; y: number } {
  const right = box.x + box.w;
  if (right + 2 + size <= width - edge) {
    return { x: right + 2, y: Math.max(edge, box.y - size / 2) };
  }
  return {
    x: Math.max(edge, Math.min(width - edge - size, right - size / 2)),
    y: Math.max(edge, box.y - size - 2),
  };
}

// A picture of a page shrunk into an option card: the page fills the card's
// width (never a band at the side), the picture is as tall as the page at that
// scale up to `cap` (never a band underneath), and a focused part is centred.
export interface ThumbFit {
  s: number;
  x: number;
  y: number;
  // The picture box, in viewer px.
  h: number;
  // The frame element, in document px.
  frameH: number;
}
export function fitThumb(
  w: number,
  cap: number,
  docH: number | null,
  focus: { x: number; y: number; w: number; h: number } | null,
  frameW: number,
): ThumbFit {
  if (!w || !cap) return { s: w / frameW || 0.1, x: 0, y: 0, h: cap, frameH: 640 };
  const doc = docH && docH > 0 ? docH : null;
  const fill = w / frameW;
  if (!focus) {
    const h = doc ? Math.min(cap, Math.floor(doc * fill)) : cap;
    return { s: fill, x: 0, y: 0, h, frameH: doc ?? h / fill };
  }
  const pad = 36;
  const fx = Math.max(0, focus.x - pad);
  const fy = Math.max(0, focus.y - pad);
  const fw = Math.min(frameW - fx, focus.w + pad * 2);
  const fh = focus.h + pad * 2;
  const s = Math.max(fill, Math.min(w / fw, cap / fh, 1));
  const tall = doc ? doc * s : Number.POSITIVE_INFINITY;
  const h = Math.min(cap, Math.floor(tall));
  const x = Math.min(0, Math.max(-fx * s + (w - fw * s) / 2, w - frameW * s));
  const y = Math.min(0, Math.max(-fy * s + (h - fh * s) / 2, h - tall));
  return { s, x, y, h, frameH: doc ?? fy + h / s };
}

export interface PinSpot {
  index: number;
  x: number;
  y: number;
}

// Pins that want the same spot (every design- and state-wide question wants the
// frame's top-left corner; two asks can share a part) step right along the
// row until they no longer touch.
export function layoutPins(pins: PinSpot[], size = 22, gap = 6): PinSpot[] {
  const placed: PinSpot[] = [];
  const step = size + gap;
  for (const pin of pins) {
    let x = pin.x;
    const clash = () =>
      placed.some((p) => Math.abs(p.x - x) < step && Math.abs(p.y - pin.y) < size);
    while (clash()) x += step;
    placed.push({ index: pin.index, x, y: pin.y });
  }
  return placed;
}

// --- marks (D11): comments placed anywhere on the render ---

export interface MarkPin {
  // 1-based among the draft's marks, so a pin keeps its number across states.
  n: number;
  // Index in draft.comments.
  index: number;
  part: string | null;
  text: string;
  // Document px.
  x: number;
  y: number;
  // Past the first step of the chain: the part it was left on is gone.
  moved: boolean;
  // The stage width it was placed at, when the stage is at another width now:
  // the page may have reflowed under it.
  placedAt: number | null;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const isBox = (b: unknown): b is [number, number, number, number] =>
  Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === "number" && Number.isFinite(v));

// Where a mark sits in the document now (Q11). The host cannot run selectors or
// match text inside the frame, so of the chain part → key → selector → quote →
// last box only the two ends apply: on the part's live box (at the same
// relative spot) while the part is there, else on the box it was left on,
// flagged as possibly moved. Offsets are read against the current document box,
// so a page that only grew taller keeps the pin inside its part.
export function anchorPoint(
  c: Pick<PartComment, "part" | "anchor">,
  report: Pick<PartsReport, "parts" | "width" | "height">,
): { x: number; y: number; moved: boolean } | null {
  const a = c.anchor;
  if (!a) return null;
  const box = isBox(a.box) ? a.box : null;
  const at =
    a.offset && a.offset.every(Number.isFinite)
      ? { x: a.offset[0] * report.width, y: a.offset[1] * report.height }
      : box
        ? { x: box[0] + box[2] / 2, y: box[1] + box[3] / 2 }
        : null;
  if (!at) return null;
  if (c.part === null) return { ...at, moved: false };
  const live = partBox(report, c.part);
  if (!live) return { ...at, moved: true };
  const rx = box && box[2] > 0 ? clamp01((at.x - box[0]) / box[2]) : 0.5;
  const ry = box && box[3] > 0 ? clamp01((at.y - box[1]) / box[3]) : 0.5;
  return { x: live.x + rx * live.w, y: live.y + ry * live.h, moved: false };
}

// The mark pins on stage for one state, numbered across the whole draft.
export function markPins(
  comments: PartComment[],
  state: string | null,
  report: Pick<PartsReport, "parts" | "width" | "height"> | undefined,
): MarkPin[] {
  const out: MarkPin[] = [];
  let n = 0;
  comments.forEach((c, index) => {
    if (!c.anchor) return;
    n++;
    // Its place is a block of a reading column (paragraphPins), no spot on a page.
    if (c.state !== state || !report || c.anchor.paragraph) return;
    const p = anchorPoint(c, report);
    const w = c.anchor.width;
    const placedAt = w && Math.round(w) !== Math.round(report.width) ? w : null;
    if (p) out.push({ n, index, part: c.part, text: c.text, ...p, placedAt });
  });
  return out;
}

// The number the next mark gets.
export const nextMark = (comments: PartComment[]): number =>
  comments.filter((c) => c.anchor).length + 1;

// --- documents: written content read as a column ---

// The text's measure; a diagram or a diff may run wider (`.reader-sf.wide`).
export const READING_W = 720;
const WRITTEN = new Set(["markdown", "mermaid", "code", "diff", "terminal", "json"]);
// Pictures that run wider than the text, for what is drawn to its own width.
const RUNS_WIDE = new Set(["mermaid", "diff", "image"]);
export const runsWide = (kind: string): boolean => RUNS_WIDE.has(kind);

// Written content with no width anyone is designing for. Pictures may sit in the
// text, but a stack of nothing else is a picture, and html is a design, with its
// parts, Try and Tune, however much prose it is stacked with.
export function readsAsDocument(widths: readonly number[], kinds: readonly string[]): boolean {
  return (
    widths.length === 0 &&
    kinds.some((k) => WRITTEN.has(k)) &&
    kinds.every((k) => WRITTEN.has(k) || k === "image")
  );
}

export interface ParagraphBlock {
  index: number;
  kind: string;
  text: string;
  box: { x: number; y: number; w: number; h: number };
}
export interface ParagraphPin {
  // Numbered as mark pins are, across the whole draft.
  n: number;
  // In draft.comments.
  index: number;
  surface: number;
  // The block it sits on, null when its paragraph has gone.
  block: number | null;
  y: number;
  // Comments stacked on one block before this one, to step it aside.
  step: number;
  text: string;
  quote: string;
}

// A paragraph is itself while its words are: places shift whenever one is added
// above. Repeated words go to the nearest, its own surface first. An edit counts as
// gone on purpose: the comment was about what those words said.
export function findParagraph(
  ref: { surface: number; index: number; text: string },
  surfaces: readonly (readonly ParagraphBlock[] | undefined)[],
): { surface: number; block: ParagraphBlock } | null {
  const near = (i: number) => {
    let best: ParagraphBlock | null = null;
    for (const b of surfaces[i] ?? []) {
      if (b.text !== ref.text) continue;
      if (!best || Math.abs(b.index - ref.index) < Math.abs(best.index - ref.index)) best = b;
    }
    return best;
  };
  const own = near(ref.surface);
  if (own) return { surface: ref.surface, block: own };
  for (let i = 0; i < surfaces.length; i++) {
    const b = near(i);
    if (b) return { surface: i, block: b };
  }
  return null;
}

// The comments on paragraphs of what is on screen. Only called gone once every
// surface has reported: a frame still loading hasn't lost anything.
export function paragraphPins(
  comments: readonly PartComment[],
  at: { state: string | null; alternative: string | null },
  surfaces: readonly (readonly ParagraphBlock[] | undefined)[],
): ParagraphPin[] {
  const out: ParagraphPin[] = [];
  const stacked = new Map<string, number>();
  const reported = surfaces.every(Boolean);
  let n = 0;
  comments.forEach((c, index) => {
    if (!c.anchor) return;
    n++;
    const ref = c.anchor.paragraph;
    if (!ref || c.state !== at.state || (c.alternative && c.alternative !== at.alternative)) return;
    const hit = findParagraph(ref, surfaces);
    if (!hit && !reported) return;
    const surface = hit ? hit.surface : Math.max(0, Math.min(ref.surface, surfaces.length - 1));
    const blockAt = hit?.block.index ?? null;
    const spot = `${surface}:${blockAt ?? `gone${index}`}`;
    const step = stacked.get(spot) ?? 0;
    stacked.set(spot, step + 1);
    out.push({
      n,
      index,
      surface,
      block: blockAt,
      // Gone, it stays near where it was.
      y: hit ? hit.block.box.y : (c.anchor.box?.[1] ?? 0),
      step,
      text: c.text,
      quote: ref.text,
    });
  });
  return out;
}

// Accents and case don't count, as in the jump search.
export const foldText = (s: string): string =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// --- the decision flow: across designs, review, keys and swipes ---

export interface AreaGroup<T> {
  // null: the rows no area claims, shown last under no heading.
  area: string | null;
  rows: T[];
}

// The project's order of its areas: the ones listed in it, never one listed only for
// what it is for.
export const rankedAreas = (areas: { name: string; alphabetical?: true }[] | undefined) =>
  (areas ?? []).flatMap((a) => (a.alphabetical ? [] : [a.name]));

// Areas in the project's order (`edit --areas`), then the ones it leaves
// out, alphabetical.
export function orderAreas(names: Iterable<string>, order: string[]): string[] {
  const rank = new Map(order.map((a, i) => [a, i]));
  return [...new Set(names)].sort(
    (a, b) =>
      (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) ||
      (rank.has(a) ? 0 : a.localeCompare(b)),
  );
}

// A Library page's rows under the areas the project named, in its area order, in their
// own order within each. With no area anywhere there is one unheaded group, so
// a project that never names one looks as it did before areas.
export function groupByArea<T>(
  rows: T[],
  areaOf: (row: T) => string | null | undefined,
  order: string[] = [],
): AreaGroup<T>[] {
  const named = new Map<string, T[]>();
  const rest: T[] = [];
  for (const row of rows) {
    const area = areaOf(row);
    if (!area) rest.push(row);
    else if (named.has(area)) named.get(area)!.push(row);
    else named.set(area, [row]);
  }
  if (named.size === 0) return [{ area: null, rows }];
  const groups: AreaGroup<T>[] = orderAreas(named.keys(), order).map((area) => ({
    area,
    rows: named.get(area)!,
  }));
  return rest.length ? [...groups, { area: null, rows: rest }] : groups;
}

// Where a design stands, read off what mockpit already holds, for its cover; null says
// nothing worth a word (one alternative, nothing asked or chosen). A resolved design gets
// none: its cover fades instead.
export type DesignStatus =
  | { kind: "open"; n: number }
  | { kind: "draft" }
  | { kind: "changed" }
  | { kind: "unseen" }
  | { kind: "working" }
  | { kind: "decided" }
  | { kind: "sent" }
  | { kind: "exploring" };

// How long after the agent's last call of its own "working" can still be said. A
// guess at how long a design takes between calls: past it the word gets weaker, and
// an agent still busy is under-reported, never the reverse.
export const WORKING_MS = 5 * 60_000;

export function activeLabel(at: string, now: number): string {
  const mins = Math.floor((now - Date.parse(at)) / 60_000);
  if (mins < 1) return "active now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
}

export const stillWorking = (calledAt: string | undefined, now: number): boolean =>
  !!calledAt && now - Date.parse(calledAt) < WORKING_MS;

export type StatusNode = Pick<
  TreeNode,
  "open" | "states" | "inUse" | "archivedAt" | "lastReplyAt" | "drafting" | "lastSend" | "status"
> & {
  alternatives: Pick<
    TreeNode["alternatives"][number],
    "state" | "status" | "updatedAt" | "changedTo"
  >[];
};

export function designStatus(node: StatusNode, now: number): DesignStatus | null {
  if (node.archivedAt) return null;
  if (node.open > 0) return { kind: "open", n: node.open };
  if (node.drafting) return { kind: "draft" };
  // The agent moved on from what the user chose, and they haven't said whether to
  // take the new one or stay.
  if (node.alternatives.some((v) => v.changedTo !== undefined)) return { kind: "changed" };
  // Ahead of In use: a Use the agent hasn't heard is still on its way.
  if (node.lastSend && !node.lastSend.delivered) return { kind: "unseen" };
  // The user spoke last and nothing has been published since: the agent's turn.
  const reply = node.lastReplyAt;
  const quiet = !!reply && node.alternatives.every((v) => v.updatedAt < reply);
  if (quiet && stillWorking(node.lastSend?.calledAt, now)) return { kind: "working" };
  if (node.inUse.length && node.states.every((st) => node.inUse.some((u) => u.state === st))) {
    return { kind: "decided" };
  }
  if (quiet) return { kind: "sent" };
  // Several designs of one screen still in play.
  const live = node.alternatives.filter((v) => isLive(v.status));
  if (node.states.some((st) => live.filter((v) => v.state === st).length > 1)) {
    return { kind: "exploring" };
  }
  return null;
}

// Everything archived and no question waiting: nothing to look at, so it is in the Archive.
export const nothingLeft = (node: Pick<TreeNode, "open" | "alternatives">): boolean =>
  node.open === 0 && !node.alternatives.some((v) => isLive(v.status));

// How far a design has come, as one number: every alternative's version summed, so
// any publish (a new version or a new alternative) raises it.
export const versionStamp = (alternatives: { version: number }[]): number =>
  alternatives.reduce((n, v) => n + v.version, 0);

// A code path cut from the left to its last two segments, the end that says
// which piece it is: "apps/onni/src/spaces/food" → "…/spaces/food".
export function shortSource(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : path;
}

export type FlowKey =
  | { kind: "pick"; n: number }
  | { kind: "step"; by: 1 | -1 }
  | { kind: "primary" }
  | { kind: "clear" };

// What a key does on the design screen, or null when it isn't ours. Keys typed
// into a field stay the field's; Enter on a focused button stays the button's
// (its own click); a chord with ⌘/Ctrl/Alt belongs to the browser. Shift with an arrow is
// a sheet cell's way to its neighbours, not a version step.
export function flowKey(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  typing: boolean;
  onControl: boolean;
}): FlowKey | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.typing) return null;
  if (/^[1-9]$/.test(e.key)) return { kind: "pick", n: Number(e.key) - 1 };
  if (e.shiftKey && e.key.startsWith("Arrow")) return null;
  switch (e.key) {
    case "ArrowRight":
      return { kind: "step", by: 1 };
    case "ArrowLeft":
      return { kind: "step", by: -1 };
    case "Escape":
      return { kind: "clear" };
    case "Enter":
      return e.onControl ? null : { kind: "primary" };
  }
  return null;
}

// --- the stage on any screen: device width, layout, zoom ---

// The widths a design is judged at. Desktop is the stage's historical width and
// what every thumbnail renders at; the others are the devices the viewer itself
// is checked on, so a design can be read at the width it will ship to.
// The design's own widths when it names them; else the ones the viewer offers.
export const widthChoices = (declared: readonly number[]): readonly number[] =>
  declared.length ? declared : DEVICE_WIDTHS.map((d) => d.w);

export const DEVICE_WIDTHS = [
  { label: "Phone", w: 390 },
  { label: "Tablet", w: 744 },
  { label: "Desktop", w: 820 },
  { label: "Wide", w: 1280 },
] as const;
export const DESKTOP_W = 820;
const PHONE_MAX = 600;
const TABLET_MAX = 900;

// Tablet is an iPad mini, held either way: Tablet in the list is its portrait width,
// and landscape is the same device turned, so it is no row of its own.
export const TABLET_PORTRAIT_W = 744;
export const TABLET_LANDSCAPE_W = 1133;
export type Orientation = "portrait" | "landscape";
export const tabletWidth = (o: Orientation): number =>
  o === "landscape" ? TABLET_LANDSCAPE_W : TABLET_PORTRAIT_W;
export const orientationOf = (w: number): Orientation | null =>
  w === TABLET_PORTRAIT_W ? "portrait" : w === TABLET_LANDSCAPE_W ? "landscape" : null;

// Only a touch screen is held one way or the other; a desktop window wider than tall is
// still a desktop, so Tablet opens there in portrait as it always has.
export const deviceOrientation = (winW: number, winH: number, coarse: boolean): Orientation =>
  coarse && winW > winH ? "landscape" : "portrait";

// The orientations Tablet can show: both on a design that names no widths, else those
// whose width it names, so a design never opens at a width it didn't ask for.
export function tabletOrientations(declared: readonly number[]): Orientation[] {
  if (!declared.length) return ["portrait", "landscape"];
  return (["portrait", "landscape"] as const).filter((o) => declared.includes(tabletWidth(o)));
}

// A touch screen opens a design at the device width it can show at true size (a phone
// at Phone, an iPad mini at Tablet in the way it is held); a mouse at desktop width. An
// iPad mini in landscape is wider than TABLET_MAX, so its short side is what tells it
// from a bigger screen.
export const defaultDeviceWidth = (winW: number, winH: number, coarse: boolean): number => {
  if (!coarse) return DESKTOP_W;
  if (winW <= PHONE_MAX) return DEVICE_WIDTHS[0].w;
  if (winW <= TABLET_MAX) return TABLET_PORTRAIT_W;
  if (winW > winH && winH > PHONE_MAX && winH <= TABLET_MAX) return TABLET_LANDSCAPE_W;
  return DESKTOP_W;
};

// The width a design opens at with nothing remembered: the device's own when the
// design names it, else the first the design names.
export function openingWidth(declared: readonly number[], device: number): number {
  if (!declared.length || declared.includes(device)) return device;
  return declared[0];
}

// Rotating the iPad while Tablet is on turns the design with it, unless the user flipped
// it by hand; that flip holds until the iPad is turned to match it, and from then on the
// rotation leads again. Returns the width to show and whether a hand flip still holds.
export function rotateTablet(
  frameW: number,
  turnedTo: Orientation,
  flipped: boolean,
  declared: readonly number[],
): { w: number; flipped: boolean } {
  const now = orientationOf(frameW);
  if (!now) return { w: frameW, flipped: false };
  if (flipped) return { w: frameW, flipped: now !== turnedTo };
  const w = tabletOrientations(declared).includes(turnedTo) ? tabletWidth(turnedTo) : frameW;
  return { w, flipped: false };
}

// A design wider than its frame (a board laid out for a desktop, opened at
// phone width) is cut off on both sides when it centers itself. Unless the user
// picked the width, the stage steps up to the next offered one, shrunk to fit,
// until the design fits or the widest is reached. Only a report measured at
// this width counts: one from before the last step would step twice.
export function overflowWidth(frameW: number, r: PartsReport | undefined): number | null {
  if (!r || r.width !== frameW || r.scrollW <= frameW + 1) return null;
  return DEVICE_WIDTHS.find((d) => d.w > frameW)?.w ?? null;
}

// A width remembered in storage counts only if it is still one we offer, or
// one the design itself asks to be judged at.
export function readDeviceWidth(raw: string | null, declared: number[] = []): number | null {
  const n = Number(raw);
  return DEVICE_WIDTHS.some((d) => d.w === n) || n === TABLET_LANDSCAPE_W || declared.includes(n)
    ? n
    : null;
}

// The kind of screen a width is drawn for, by the same breakpoints the
// default width is picked by.
export type WidthKind = "phone" | "tablet" | "desktop";
export const widthKind = (w: number): WidthKind =>
  w <= PHONE_MAX ? "phone" : w < DESKTOP_W ? "tablet" : "desktop";

// The widest of two or more desktop widths: Wide, not a second Desktop.
export function wideWidth(widths: readonly number[]): number | null {
  const desktop = widths.filter((w) => widthKind(w) === "desktop");
  return desktop.length > 1 ? Math.max(...desktop) : null;
}

// A device width by name where it is one we know ("Phone 390"), else its px.
export const widthLabel = (w: number): string => {
  if (w === TABLET_LANDSCAPE_W) return "Tablet landscape";
  const d = DEVICE_WIDTHS.find((x) => x.w === w);
  return d ? d.label : `${w}`;
};

// The width menu's rows: a design's widths in its order, with Tablet's two
// orientations as one row that shows the one on stage.
export function deviceRows(widths: readonly number[], frameW: number): number[] {
  const rows: number[] = [];
  for (const w of widths) {
    const o = orientationOf(w);
    if (!o) rows.push(w);
    else if (!rows.some((r) => orientationOf(r))) rows.push(orientationOf(frameW) ? frameW : w);
  }
  return rows;
}

// Every width on the canvas in the design's order, the live one in its place
// (or first, when the user picked one the design does not name). Only "All widths"
// spreads them: a width picked alone is the only one drawn, since the rest were
// clipped at the canvas's edge and read as if the pick hadn't taken. "All widths"
// on a design that names none lays out the viewer's own; a phone shows one page.
export function boardWidths(
  named: readonly number[],
  frameW: number,
  all: boolean,
  phone: boolean,
): number[] {
  const declared = phone || !all ? [] : named.length ? [...named] : DEVICE_WIDTHS.map((d) => d.w);
  return declared.includes(frameW) ? declared : [frameW, ...declared];
}

// The canvas, in screen px: a margin round the artboards, and the space between
// them (scaled with them).
export const BOARD_PAD = 16;
export const BOARD_GAP = 64;

// --- the open screen's margins ---

export const LEFT_MARGIN_W = 184;
// On a tablet the states are pictures alone, so the margin gives the design more room.
export const LEFT_THUMBS_W = 120;
export const RIGHT_MARGIN_W = 320;
// The tool strip: 38 wide, 8 off the canvas's edge at its furthest. The canvas's own
// pad is the gap between it and the design.
export const TOOL_BAND_W = 46;
// The neighbouring steps beside the canvas, and the room they take.
export const GHOST_W = 112;
// Below this the design is shrunk too far to judge, so a margin gives up its
// place and becomes a tab. The audit measured today's card leaving a 1280 page
// at 50%, and 80% with it hidden: docking must never cost more than that.
export const MARGIN_MIN_SCALE = 0.8;

// What the design's width leaves room for, at this window. The right margin goes
// last, since it holds the question being answered. Across only: the height fit
// doesn't change with the margins, so it can't decide them.
//
//   1280 design, window 1280: both 53.6%, right only 68.0%, left only 78.6%,
//     neither 93.0% (then the height fit: 87.3% at 800 tall, a long page).
//   1280 design, window 1440: both 66.1%, right only 80.5%, neither 100%.
export function marginLayout(o: {
  winW: number;
  // The live artboard, or the whole row of them under "All widths".
  designW: number;
  tools: boolean;
  left: boolean;
  right: boolean;
  leftW: number;
}): { left: boolean; right: boolean } {
  const room = o.winW - (o.tools ? TOOL_BAND_W : 0) - 2 * BOARD_PAD;
  const fits = (left: boolean, right: boolean) =>
    (room - (left ? o.leftW : 0) - (right ? RIGHT_MARGIN_W : 0)) / o.designW >= MARGIN_MIN_SCALE;
  if (o.left && o.right && fits(true, true)) return { left: true, right: true };
  if (o.right && fits(false, true)) return { left: false, right: true };
  if (o.left && fits(true, false)) return { left: true, right: false };
  return { left: false, right: false };
}

// Inspect zooms between fitting the screen and twice the design's size; the
// canvas also zooms out to "all", every width side by side.
export type Zoom = "fit" | "all" | number;
export const MAX_ZOOM = 2;
export const clampZoom = (z: number, fit: number, max = MAX_ZOOM): number =>
  Math.max(Math.min(fit, 1), Math.min(max, Number.isFinite(z) ? z : fit));

// Keeps the point under the pinch's midpoint still while the scale changes:
// `scroll` and `mid` are in the scroller's px at scale z0, the result at z1.
export const zoomScroll = (scroll: number, mid: number, z0: number, z1: number): number =>
  Math.max(0, ((scroll + mid) * z1) / z0 - mid);

// --- versions as the user counts them ---

// One exact version of one alternative: what the stage shows, what Use puts
// in use.
export interface VersionRef {
  alternative: string;
  version: number;
}
export const sameVersion = (a: VersionRef | null | undefined, b: VersionRef | null | undefined) =>
  !!a && !!b && a.alternative === b.alternative && a.version === b.version;

// Every version of every alternative in a state, in the order they were published:
// `n` is its place in that timeline, which the version arrows walk. The user
// never reads `n`, only the agent's own number (versionName).
export interface VersionStep extends VersionRef {
  n: number;
  postId: string;
  at: string;
  prompt?: string;
  hidden: boolean;
  kinds: string[];
  // The still of this version's page, which overviews show instead of it.
  poster?: string;
  forkedFrom?: VersionRef;
  rewrites?: number;
}

type StepSource = Pick<
  AlternativeView,
  | "postId"
  | "state"
  | "alternative"
  | "version"
  | "updatedAt"
  | "history"
  | "surfaces"
  | "forkedFrom"
  | "rewrites"
>;

export const posterOfSurfaces = (surfaces: readonly object[]) => {
  const page = surfaces.find((s) => "kind" in s && s.kind === "html");
  return page && "poster" in page && typeof page.poster === "string" ? { poster: page.poster } : {};
};

// The previous object for whatever a refetch returned unchanged: <For> keeps a
// row by identity, so a fresh copy would rebuild its card and restart its frame.
export function keepSame<T>(was: readonly T[], next: readonly T[], key: (x: T) => string): T[] {
  const old = new Map(was.map((x) => [key(x), x]));
  return next.map((x) => {
    const prior = old.get(key(x));
    return prior !== undefined && JSON.stringify(prior) === JSON.stringify(x) ? prior : x;
  });
}

// A refetch (a poster landing, a sibling published) rebuilds every ask, the built-in
// Which alternative? included. New option objects make each answer card a new element,
// and a press on the old card released on the new one is no click: keep what held.
export function keepSameAsks(was: readonly Ask[], next: readonly Ask[]): Ask[] {
  const old = new Map(was.map((a) => [a.id, a]));
  return next.map((a) => {
    const prior = old.get(a.id);
    if (!prior) return a;
    if (JSON.stringify(prior) === JSON.stringify(a)) return prior;
    return { ...a, options: keepSame(prior.options, a.options, (o) => o.id) };
  });
}

export const stepKey = (x: VersionRef): string => `${x.alternative}@${x.version}`;

export function versionSteps(alternatives: StepSource[], state: string | null): VersionStep[] {
  const rows = alternatives
    .filter((v) => v.state === state)
    .flatMap((v, order) => {
      const history = v.history?.length
        ? v.history
        : [
            {
              version: v.version,
              at: v.updatedAt,
              surfaceKinds: v.surfaces.map((x) => x.kind),
              ...posterOfSurfaces(v.surfaces),
            },
          ];
      return history.map((h) => ({
        order,
        step: {
          n: 0,
          alternative: v.alternative,
          version: h.version,
          postId: v.postId,
          at: h.at,
          ...("prompt" in h && h.prompt ? { prompt: h.prompt } : {}),
          hidden: "hidden" in h && h.hidden === true,
          kinds: h.surfaceKinds as string[],
          ...("poster" in h && typeof h.poster === "string" ? { poster: h.poster } : {}),
          ...(v.forkedFrom ? { forkedFrom: v.forkedFrom } : {}),
          ...(v.rewrites ? { rewrites: v.rewrites } : {}),
        },
      }));
    });
  rows.sort(
    (a, b) =>
      a.step.at.localeCompare(b.step.at) || a.order - b.order || a.step.version - b.step.version,
  );
  return rows.map((r, i) => ({ ...r.step, n: i + 1 }));
}

// A version as the user reads it: the agent's own number, so "Dark v2" is the
// agent's dark@2, with the alternative's name in front when its state has others.
export const alternativeName = (alternative: string): string =>
  `${alternative.charAt(0).toUpperCase()}${alternative.slice(1)}`;

export const versionName = (ref: VersionRef, named: boolean): string =>
  named ? `${alternativeName(ref.alternative)} v${ref.version}` : `v${ref.version}`;

export const stepFor = (steps: VersionStep[], ref: VersionRef | null | undefined) =>
  ref ? steps.find((x) => sameVersion(x, ref)) : undefined;

// The next or previous version to show from `ref`, passing over hidden ones.
// The Versions list, one line per alternative with the newest on top, from its far end:
// so the arrows go up and down the list you can see, not across alternatives by date.
export function listedSteps(steps: VersionStep[]): VersionStep[] {
  const newest = [...steps].reverse();
  const lines = [...new Set(newest.map((x) => x.alternative))];
  return lines.flatMap((v) => newest.filter((x) => x.alternative === v)).reverse();
}

export function neighbourStep(
  steps: VersionStep[],
  ref: VersionRef | null,
  by: 1 | -1,
): VersionStep | null {
  const at = steps.findIndex((x) => sameVersion(x, ref));
  for (let i = at + by; i >= 0 && i < steps.length; i += by) {
    if (!steps[i].hidden) return steps[i];
  }
  return null;
}

// The versions a state's history draws: one line per alternative, starting one
// column right of the version it was forked from (or at the left), its
// versions in order along it. Its columns and rows are grid cells; edges join a
// version to the next one shown on its line, and a line's first to its fork.
export interface HistoryCell {
  step: VersionStep;
  col: number;
  row: number;
}
export interface HistoryLayout {
  cells: HistoryCell[];
  edges: { from: HistoryCell; to: HistoryCell }[];
  cols: number;
  rows: number;
}

export function historyLayout(steps: VersionStep[]): HistoryLayout {
  const lines = new Map<string, VersionStep[]>();
  for (const st of [...steps].sort((a, b) => a.version - b.version)) {
    const line = lines.get(st.alternative) ?? [];
    line.push(st);
    lines.set(st.alternative, line);
  }
  // Lines in the order their first version appears, so a fork comes after
  // the line it branched from.
  const order = [...lines.keys()].sort(
    (a, b) => lines.get(a)![0].n - lines.get(b)![0].n || a.localeCompare(b),
  );
  const cells: HistoryCell[] = [];
  const edges: HistoryLayout["edges"] = [];
  const at = (ref: VersionRef) => cells.find((c) => sameVersion(c.step, ref));
  order.forEach((alternative, row) => {
    const line = lines.get(alternative)!;
    const fork = line[0].forkedFrom;
    // A fork from a version no longer shown starts beside the nearest one before it.
    const parent = fork
      ? (at(fork) ??
        cells
          .filter((c) => c.step.alternative === fork.alternative && c.step.version <= fork.version)
          .at(-1))
      : undefined;
    let col = parent ? parent.col + 1 : 0;
    let prev = parent;
    for (const st of line) {
      const cell = { step: st, col, row };
      cells.push(cell);
      if (prev) edges.push({ from: prev, to: cell });
      prev = cell;
      col++;
    }
  });
  return {
    cells,
    edges,
    cols: Math.max(0, ...cells.map((c) => c.col + 1)),
    rows: order.length,
  };
}

// --- flows ---

// The flow the bar walks on a screen: the one the user came through when the
// screen is a step of it, else the first that has it.
export function flowFor<F extends { name: string; steps: FlowStep[] }>(
  flows: F[],
  screen: FlowStep,
  cameThrough: string | null,
): F | null {
  const has = (f: F) => f.steps.some((x) => sameScreen(x, screen));
  return flows.find((f) => f.name === cameThrough && has(f)) ?? flows.find(has) ?? null;
}

// Where a design's data-goto points: "next" / "prev" along the steps, else
// "<design>:<state>" (or a bare "<design>", its first state) of this project.
// Anything else, a URL included, points nowhere.
export function gotoTarget(
  to: string,
  steps: FlowStep[],
  at: number,
  statesOf: (slug: string) => (string | null)[] | undefined,
): FlowStep | null {
  const word = to.trim();
  if (word === "next" || word === "prev") return steps[at + (word === "next" ? 1 : -1)] ?? null;
  const colon = word.indexOf(":");
  const design = (colon < 0 ? word : word.slice(0, colon)).trim();
  const states = design ? statesOf(design) : undefined;
  if (!states?.length) return null;
  if (colon < 0) return { design, state: states[0] };
  const state = word.slice(colon + 1).trim();
  return states.includes(state) ? { design, state } : null;
}

// The width a design is designed at: its first declared one, else a desktop's.
export const designWidth = (node: Pick<TreeNode, "widths">): number => node.widths[0] ?? 1280;

export interface ScreenPicture {
  postId: string;
  surface: number;
  version: number;
  instancesKey?: string;
  inUse: boolean;
  poster?: string;
  rewrites?: number;
}

// What a screen (one state of a design) looks like now: what's in use, else what the
// agent recommends, else the first still live, else the first of any; null when it has
// nothing that renders as a picture. Parallel alternatives have no "newest": they arrive
// within minutes of each other, so the last to land says nothing. Inside one alternative
// the newest does win, unless it was hidden.
export function screenPicture(
  node: Pick<TreeNode, "inUse" | "alternatives"> & { recommended?: TreeNode["recommended"] },
  state: string | null,
): ScreenPicture | null {
  const inState = node.alternatives.filter((v) => v.state === state);
  const use = node.inUse.find((u) => u.state === state);
  const used = use && inState.find((v) => v.alternative === use.alternative);
  const live = inState.filter((x) => isLive(x.status));
  const recommended = node.recommended?.find((r) => r.state === state)?.alternative;
  const v = used ?? live.find((x) => x.alternative === recommended) ?? live[0] ?? inState[0];
  if (!v || v.surface < 0) return null;
  const version = used && use ? use.version : (v.coverVersion ?? v.version);
  const poster =
    version === v.version ? v.poster : version === v.coverVersion ? v.coverPoster : v.inUsePoster;
  return {
    postId: v.postId,
    surface: v.surface,
    version,
    ...(poster ? { poster } : {}),
    ...(v.instancesKey ? { instancesKey: v.instancesKey } : {}),
    ...(v.rewrites ? { rewrites: v.rewrites } : {}),
    inUse: !!used,
  };
}

// --- what a declared screen doesn't have yet ---

// Only on a screen with a drawn design: on an idea, a document or a component these would
// be noise, and on a plan the whole screen is the outline. Once per screen, not per
// state: seven states times three would be twenty-one frames of nothing.
// Only a declared screen with a design drawn: an idea, a document or a component owes
// nobody an empty state.
export const canOutline = (
  design: Pick<DesignDetail, "kind" | "archivedAt">,
  alternatives: { surfaces: { kind?: unknown }[] }[],
): boolean =>
  design.kind === "screen" &&
  !design.archivedAt &&
  alternatives.some((v) => v.surfaces.some((x) => x.kind === "html"));

export function missingStates(
  design: Pick<DesignDetail, "kind" | "states" | "archivedAt" | "stateOutlines">,
  alternatives: { surfaces: { kind?: unknown }[] }[],
): StateOutlineRow[] {
  return canOutline(design, alternatives) ? owedStates(design) : [];
}

// --- the grid of alternatives and states ---

// "Clay: linen, terracotta and pine" reads as a name and what it is: the name alone
// where room is short, the rest on a line of its own under it.
export function splitLabel(label: string): { name: string; sub?: string } {
  const at = label.indexOf(": ");
  if (at < 1 || at > 32) return { name: label };
  const sub = label.slice(at + 2).trim();
  return sub ? { name: label.slice(0, at), sub } : { name: label };
}
