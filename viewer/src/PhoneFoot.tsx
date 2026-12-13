// A phone's foot, under the design: the alternatives of the state on stage as chips, and
// one row of tools ending in the one button that sends. A tap on a chip puts that
// alternative on stage, a tap on the one on stage opens what it is, and a press held on
// one offers Pick and Remove. Versions, history and activity are behind the top bar's ⋯:
// here the choice is between alternatives, each at its newest version.

import { createSignal, For, Show } from "solid-js";
import { framePicks } from "../../server/marks.ts";
import { isLive } from "../../server/types.ts";
import type { AlternativeView } from "./api.ts";
import {
  canDesign,
  canFrame,
  picksAlternative,
  runFrameAction,
  subjectOf,
} from "./frameActions.ts";
import { host, readonly } from "./host.ts";
import { Icon } from "./icons.tsx";
import { alternativeName, isBuiltinAsk } from "./logic.ts";
import { usePopover } from "./popover.ts";
import { questionDotted } from "./QuestionDot.tsx";
import { SendButton } from "./SendList.tsx";
import type { DesignScreenState } from "./state.ts";
import { CanvasTools, NewVersionButton, UseButton } from "./VersionBar.tsx";
import { win } from "./viewport.ts";

// How long a finger rests on a chip before it is a hold, and how far it may drift.
const HOLD_MS = 450;
const HOLD_SLOP = 10;
const ACTS_W = 220;

// What there is to choose between on stage, in the order the state lists them.
export const liveAlternatives = (s: DesignScreenState) =>
  s.inState(s.activeState()).filter((v) => isLive(v.status));

// An alternative on stage at its newest version still shown.
export function showAlternative(s: DesignScreenState, alternative: string) {
  const step = s
    .steps()
    .filter((x) => x.alternative === alternative && !x.hidden)
    .at(-1);
  if (step) s.showVersion(step);
  else s.chooseAlternative(alternative);
}

// A Set's items waiting to be put in use: then the one button is Use, else it is Send,
// which carries an idea's pick with the rest.
export const picksToUse = (s: DesignScreenState) =>
  !readonly() &&
  canDesign(s, "use") &&
  !!s.design()?.set &&
  framePicks(s.marks(), { isSet: !!s.design()?.set, rows: s.alternatives() }).length > 0 &&
  (!s.lastUse() || s.changedSinceUse());

export function PhoneFoot(props: {
  s: DesignScreenState;
  // A document: read and answered, with no page to try and nothing to put in use.
  reading: boolean;
  // Nothing drawn in this state yet.
  undrawn: boolean;
  ref?: (el: HTMLElement) => void;
}) {
  const s = props.s;
  const asks = () => new Set(s.flow().map((e) => e.ask.id));
  const asked = () => [...asks()].filter((id) => !isBuiltinAsk({ id })).length;
  const waiting = () => asks().size > 0 && !s.design()?.archivedAt;
  const up = () => !s.questionHidden() && !!s.curAsk() && !s.design()?.archivedAt;
  const live = () => (props.reading || props.undrawn ? [] : liveAlternatives(s));
  const onStage = (v: AlternativeView) => s.activeAlternative()?.alternative === v.alternative;

  // The note of the alternative on stage, open: asked for, never standing over the design.
  const [noted, setNoted] = createSignal(false);
  const note = () => (noted() ? s.activeAlternative()?.description : undefined);

  const [acts, setActs] = createSignal<{ v: AlternativeView; x: number } | null>(null);
  let chipEl: HTMLElement | undefined;
  let pop: HTMLDivElement | undefined;
  usePopover(
    () => !!acts(),
    () => setActs(null),
    () => chipEl,
    () => pop,
  );
  const offers = (v: AlternativeView) => canFrame(s, "main", { v }) || canFrame(s, "delete", { v });
  const openActs = (v: AlternativeView, el: HTMLElement) => {
    if (!offers(v)) return;
    chipEl = el;
    const left = el.getBoundingClientRect().left;
    setActs({ v, x: Math.max(8, Math.min(left, win().w - ACTS_W - 8)) });
  };
  // The click a hold ends in must not also choose the chip.
  let held = false;
  let hold: { timer: number; x: number; y: number } | null = null;
  const drop = () => {
    if (hold) host().window.clearTimeout(hold.timer);
    hold = null;
  };
  const press = (e: PointerEvent, v: AlternativeView) => {
    held = false;
    drop();
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    hold = {
      x: e.clientX,
      y: e.clientY,
      timer: host().window.setTimeout(() => {
        held = true;
        openActs(v, el);
      }, HOLD_MS),
    };
  };
  const drift = (e: PointerEvent) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) drop();
  };
  const tap = (v: AlternativeView) => {
    if (held) {
      held = false;
      return;
    }
    if (onStage(v)) setNoted(!noted());
    else {
      setNoted(false);
      showAlternative(s, v.alternative);
    }
  };
  const mark = (v: AlternativeView) => s.markOf(subjectOf({ v }));
  // A whole alternative reads as its row does beside a desktop's design: a dot while the
  // pick waits for Send, a check once a Send decided it.
  const whole = (v: AlternativeView) => picksAlternative(s, { v });
  const picked = (v: AlternativeView) =>
    whole(v) ? s.pickedAlternative(v.alternative) && !decided(v) : mark(v) === "main";
  const decided = (v: AlternativeView) =>
    v.status === "inUse" && !(whole(v) && s.pendingPicks().length);
  const run = (id: "main" | "delete") => {
    const at = acts();
    setActs(null);
    if (at) runFrameAction(s, id, { v: at.v });
  };

  return (
    <div class="pfoot" ref={(el) => props.ref?.(el)}>
      <Show when={!up() && live().length > 1}>
        <Show when={note()}>{(text) => <p class="pnote">{text()}</p>}</Show>
        <div class="pchips" role="group" aria-label="Alternatives">
          <For each={live()}>
            {(v) => (
              <button
                type="button"
                class="pchip"
                classList={{ on: onStage(v) }}
                aria-pressed={onStage(v)}
                aria-label={`${alternativeName(v.alternative)}${picked(v) ? ", picked" : ""}${
                  decided(v) ? (whole(v) ? ", decided" : ", in use") : ""
                }`}
                title={offers(v) ? "Hold to pick or remove" : undefined}
                onPointerDown={(e) => press(e, v)}
                onPointerMove={drift}
                onPointerUp={drop}
                onPointerCancel={drop}
                onPointerLeave={drop}
                onContextMenu={(e) => {
                  e.preventDefault();
                  drop();
                  held = e.pointerType !== "mouse";
                  openActs(v, e.currentTarget);
                }}
                onClick={() => tap(v)}
              >
                <Show when={picked(v)}>
                  <Show when={whole(v)} fallback={<Icon name="star" />}>
                    <i class="pchip-pk" aria-hidden="true" />
                  </Show>
                </Show>
                <Show when={decided(v)}>
                  <Icon name="check" />
                </Show>
                <span>{alternativeName(v.alternative)}</span>
              </button>
            )}
          </For>
        </div>
        <Show when={acts()}>
          {(at) => (
            <div
              class="pacts"
              role="menu"
              aria-label={alternativeName(at().v.alternative)}
              style={{ left: `${at().x}px`, width: `${ACTS_W}px` }}
              ref={(el) => (pop = el)}
            >
              <Show when={canFrame(s, "main", { v: at().v })}>
                <button type="button" role="menuitem" onClick={() => run("main")}>
                  <Show when={whole(at().v)} fallback={<Icon name="star" />}>
                    <i class="pchip-pk" classList={{ off: !picked(at().v) }} aria-hidden="true" />
                  </Show>
                  {picked(at().v) ? "Unpick" : "Pick"}
                </button>
              </Show>
              <Show when={canFrame(s, "delete", { v: at().v })}>
                <button type="button" role="menuitem" class="rm" onClick={() => run("delete")}>
                  <Show when={whole(at().v)} fallback={<Icon name="trash" />}>
                    <Icon name="close" />
                  </Show>
                  {whole(at().v) ? "Not this" : "Remove"}
                </button>
              </Show>
            </div>
          )}
        </Show>
      </Show>
      <div class="pfbar" role="toolbar" aria-label="Tools">
        <Show when={!up() && !props.undrawn}>
          <Show when={!readonly()}>
            <NewVersionButton s={s} />
          </Show>
          <Show when={!props.reading}>
            <div class="tools">
              <CanvasTools s={s} page />
            </div>
          </Show>
        </Show>
        {/* Only while something waits, and not while the dot stands in for the sheet. */}
        <Show when={(waiting() || up()) && !questionDotted(s)}>
          <button
            type="button"
            class="pq"
            classList={{ on: up() }}
            aria-pressed={up()}
            onClick={() => (up() ? s.setCardMin(true) : s.goOwed())}
          >
            <Show when={asked()} fallback="Question">
              {(k) => `Question · ${k()}`}
            </Show>
          </button>
        </Show>
        <span class="grow" />
        <Show when={!up() && !props.reading && !props.undrawn}>
          <Show when={picksToUse(s)} fallback={<SendButton s={s} />}>
            <UseButton s={s} primary />
          </Show>
        </Show>
      </div>
    </div>
  );
}
