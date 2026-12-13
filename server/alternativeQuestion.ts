// A question keeps the answers the agent gave it. One whose answers name alternatives puts
// its pick in use in the states it applies to, and an alternative answer the user hid is an
// archived alternative, not a second list that could disagree with Focus's list of
// alternatives. A state's other alternatives are never added to it: they are picked from
// their own list. The server and the viewer share these rules. Runtime-agnostic.

import { colorAnswers } from "./colorChoices.ts";
import {
  type AnswerStanding,
  type Ask,
  type AskOption,
  askAnswered,
  BUILTIN_ASK_ID,
  type Design,
  type Knobs,
  isLive,
  optionState,
  type PostStatus,
  type AlternativeStatus,
} from "./types.ts";

// A post or an alternative view: all these rules need of one.
export type AlternativeRow = {
  state: string | null;
  alternative: string;
  status: PostStatus | AlternativeStatus;
  knobs?: Knobs;
};

// The id of an answer mockpit once added for an alternative the question left out. None
// are added now; replies and drafts written before still name them.
const ADDED = "added:";
export const addedAnswerId = (alternative: string) => `${ADDED}${alternative}`;

export const isBuiltinAskId = (id: string): boolean =>
  id === BUILTIN_ASK_ID || id.startsWith(`${BUILTIN_ASK_ID}:`);

const scopeStates = (ask: Ask, design: Pick<Design, "states">): (string | null)[] =>
  ask.scope === "state" ? [ask.state ?? null] : design.states.length ? design.states : [null];

// The states an alternative answer of this question puts in use.
export function optionStates(
  ask: Ask,
  option: AskOption,
  design: Pick<Design, "states">,
): (string | null)[] {
  if (option.version !== undefined) return [optionState(ask, design)];
  return scopeStates(ask, design);
}

// The question as the user meets it: the agent's answers, then one per colour preset its
// knob has.
export function withColorAnswers(
  ask: Ask,
  design: Pick<Design, "states"> & Partial<Pick<Design, "knobs" | "looks">>,
  rows: AlternativeRow[],
) {
  const colors =
    !ask.dismissed && design.looks?.length
      ? colorAnswers(ask, design.knobs ?? {}, rows, design.looks)
      : [];
  return colors.length ? { ...ask, options: [...ask.options, ...colors] } : ask;
}

// The alternative answers the user hid that the question no longer offers: the agent may
// drop one asking again.
// They still read as hidden there, and showing one again brings its alternative back.
export function hiddenAlternativeAnswers(ask: Ask, standing: AnswerStanding): AskOption[] {
  return standing.hidden.flatMap((h) =>
    h.alternative && !ask.options.some((o) => o.id === h.id)
      ? [{ id: h.id, label: h.label, alternative: h.alternative }]
      : [],
  );
}

// An alternative answer of an open question whose alternative is archived everywhere it would go
// in use: hidden, since hiding one is archiving it. An answered question shows its
// archived answers as such, with the way back.
export function archivedAnswer(
  ask: Ask,
  option: AskOption,
  design: Pick<Design, "states">,
  rows: AlternativeRow[],
): boolean {
  if (!option.alternative || ask.scope === "part" || askAnswered(ask)) return false;
  const states = optionStates(ask, option, design);
  const mine = rows.filter((r) => r.alternative === option.alternative && states.includes(r.state));
  return mine.length > 0 && !mine.some((r) => isLive(r.status));
}

// Auto-popping built-in "Which alternative?" is retired: plain One stays quiet when no
// agent asked a question, and Sets never treat items as competing alternatives.
// Historical built-in replies/standings still read via `builtinAsk` in types.ts.
export function needsBuiltinAsk(
  _asks: Ask[],
  _design: Pick<Design, "states" | "kind">,
  _rows: AlternativeRow[],
  _state: string | null,
): boolean {
  return false;
}
