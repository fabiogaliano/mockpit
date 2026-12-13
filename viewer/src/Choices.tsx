// The Choices panel's list, under the open question if there is one: the state's
// alternatives, the presets, then each choice knob the frame on stage reads (choices.ts), and
// under a folded Fine-tune the rest of its knobs, each in its declared control.
// Every group is the same thing: a heading that folds it, showing the current pick while
// folded, and its values, which a mouse on one previews on the stage and a click picks. An
// alternative is a picture of it; a knob's value a name; a colour with options a swatch.

import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  on,
  onCleanup,
  Show,
  untrack,
} from "solid-js";
import { type PaneValue, PaneStore } from "tunekit/core";
import { explicitKnob } from "../../server/knobs.ts";
import type { KnobConfig, KnobValue } from "../../server/types.ts";
import { isLive, recommendedAlternative } from "../../server/types.ts";
import { type AlternativeView, assetUrl } from "./api.ts";
import { ArchivedGhost } from "./ArchivedGhost.tsx";
import { PresetsRow } from "./Looks.tsx";
import { Reason } from "./Reason.tsx";
import type { ChoiceGroup, Choices, FineKnob } from "./choices.ts";
import { FINE_GROUP, knobGroup } from "./choices.ts";
import { canFrame, picksAlternative, runFrameAction } from "./frameActions.ts";
import { createHold } from "./holdPreview.ts";
import { readonly } from "./host.ts";
import { Icon } from "./icons.tsx";
import { ALTERNATIVES_GROUP, alternativeName, safeColor, type VersionStep } from "./logic.ts";
import type { DesignScreenState } from "./state.ts";
import { posterShown } from "./systemRev.ts";
import { mountTunePane, paneControl, tunePalette } from "./tune.ts";

export function ChoicesList(props: { s: DesignScreenState; c: Choices }) {
  const c = props.c;
  return (
    <Show
      when={
        c.hasAlternatives() ||
        c.paths().length ||
        c.fine().length ||
        c.idle().length ||
        props.s.looksHere().length
      }
    >
      <div class="chs">
        <Show when={c.hasAlternatives()}>
          <AlternativesGroup s={props.s} c={c} />
        </Show>
        <PresetsRow s={props.s} />
        <For each={c.paths()}>
          {(path) => (
            <Show when={c.group(path)}>
              {(g) => (
                <Show when={g().colour} fallback={<KnobGroup c={c} g={g()} />}>
                  <ColourRow c={c} g={g()} />
                </Show>
              )}
            </Show>
          )}
        </For>
        <FineTune s={props.s} c={c} />
        <Show when={c.idle().length}>
          <div class="chg-idle">
            <For each={c.idle()}>
              {(k) => (
                <p class="chg-note">{`${k.label} hidden: only with ${k.on} ${k.values.join(" or ")}.`}</p>
              )}
            </For>
          </div>
        </Show>
      </div>
    </Show>
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

// The knobs that don't reshape the design, folded under one heading until opened.
function FineTune(props: { s: DesignScreenState; c: Choices }) {
  const c = props.c;
  const open = () => c.isOpen(FINE_GROUP);
  // By path: the knobs are rebuilt on every draft change, and a remounted row would take a
  // slider out from under the pointer.
  const paths = createMemo(() => c.fine().map((k) => k.path), [], { equals: sameList });
  return (
    <Show when={paths().length}>
      <section class="chg fine" classList={{ shut: !open() }}>
        <div class="chg-h">
          <button
            type="button"
            class="chg-fold"
            aria-expanded={open()}
            onClick={() => c.toggle(FINE_GROUP)}
          >
            <b>Fine-tune</b>
            <span class="chg-cur">
              {open()
                ? ""
                : c
                    .fine()
                    .map((k) => k.label.toLowerCase())
                    .join(", ")}
            </span>
          </button>
          <button
            type="button"
            class="chg-chev"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => c.toggle(FINE_GROUP)}
          >
            <Icon name={open() ? "up" : "down"} />
          </button>
        </div>
        <Show when={open()}>
          <For each={paths()}>
            {(path) => (
              <Show when={c.fine().find((k) => k.path === path)}>
                {(k) => <FineRow s={props.s} c={c} k={k()} />}
              </Show>
            )}
          </For>
        </Show>
      </section>
    </Show>
  );
}

// One fine knob: an action is ▶, a select with no pictures its names, the rest the control
// Tune draws for it.
function FineRow(props: { s: DesignScreenState; c: Choices; k: FineKnob }) {
  const c = props.c;
  const declared = () => explicitKnob(props.k.cfg);
  const options = () => {
    const d = declared();
    return d.type === "select"
      ? d.options.map((o) => (typeof o === "string" ? { value: o, label: o } : o))
      : null;
  };
  return (
    <div class="fine-row" data-knob-row={props.k.path}>
      <Show when={c.scope(props.k.path) || c.changed(props.k.path)}>
        <div class="fine-meta">
          <Show when={c.changed(props.k.path)}>
            <ChangedDot />
          </Show>
          <span class="chg-scope">{c.scope(props.k.path)}</span>
          <Show when={c.changed(props.k.path) && !readonly()}>
            <ResetButton c={c} path={props.k.path} label={props.k.label} />
          </Show>
        </div>
      </Show>
      <Show
        when={declared().type !== "action"}
        fallback={
          <div class="fine-act">
            <span>{props.k.label}</span>
            <button
              type="button"
              class="chc"
              onClick={() => props.s.playAction(props.k.path)}
              aria-label={`Play ${props.k.label}`}
            >
              ▶ Play
            </button>
          </div>
        }
      >
        <Show
          when={options()}
          fallback={
            <KnobPane
              s={props.s}
              label={props.k.label}
              cfg={() => props.k.cfg}
              value={() => c.value(props.k.path)}
              onChange={(v) => c.pick(props.k.path, v)}
            />
          }
        >
          {(list) => (
            <>
              <span class="fine-label">{props.k.label}</span>
              <div class="chips-row" role="group" aria-label={props.k.label}>
                <For each={list()}>
                  {(v) => (
                    <button
                      type="button"
                      class="chc"
                      classList={{ on: c.isPicked(props.k.path, v.value) }}
                      aria-pressed={c.isPicked(props.k.path, v.value)}
                      disabled={readonly()}
                      onClick={() => c.pick(props.k.path, v.value)}
                    >
                      {v.label}
                    </button>
                  )}
                </For>
              </div>
            </>
          )}
        </Show>
      </Show>
    </div>
  );
}

// A knob in tunekit's control for it, alone in its own pane: what Tune would draw, here.
function KnobPane(props: {
  s: DesignScreenState;
  label: string;
  cfg: () => KnobConfig;
  value: () => KnobValue | undefined;
  onChange: (v: KnobValue) => void;
}) {
  const id = `mockpit-fine:${createUniqueId()}`;
  const pane = mountTunePane(id);
  const key = props.label;
  const control = createMemo(() => JSON.stringify(paneControl(props.cfg(), tunePalette(props.s))));
  createEffect(
    on(control, (sig) => {
      const out = { [key]: JSON.parse(sig) };
      PaneStore.registerPanel(id, key, out);
      const v = untrack(props.value);
      if (v !== undefined) PaneStore.updateValues(id, { [key]: v as PaneValue });
      // tunekit's view takes the values at registering and hears a panel once re-rendered.
      PaneStore.updatePanel(id, key, out);
      const stop = PaneStore.subscribe(id, () => {
        const now = PaneStore.getValues(id)[key] as KnobValue | undefined;
        if (now === undefined || same(now, untrack(props.value))) return;
        props.onChange(now);
      });
      onCleanup(() => {
        stop();
        PaneStore.unregisterPanel(id);
      });
    }),
  );
  // The draft can change under it: a reset, a preset, another tab.
  createEffect(() => {
    const v = props.value();
    if (v !== undefined && !same(PaneStore.getValues(id)[key], v)) {
      PaneStore.updateValues(id, { [key]: v as PaneValue });
    }
  });
  return <div class="fine-pane" ref={(el) => el.append(pane)} />;
}

// Changed from what the agent sent, on its own row.
const ChangedDot = () => (
  <i class="chdot" role="img" aria-label="Changed" title="Changed">
    {""}
  </i>
);

function ResetButton(props: { c: Choices; path: string; label: string }) {
  return (
    <button
      type="button"
      class="chg-reset"
      title="Back to the agent's value"
      aria-label={`Reset ${props.label}`}
      onClick={() => props.c.reset(props.path)}
    >
      ↺ Reset
    </button>
  );
}

// The dot that says a group is new to this browser.
const NewDot = () => (
  <i class="newdot" role="img" aria-label="New" title="New">
    {""}
  </i>
);

function GroupHead(props: {
  c: Choices;
  id: string;
  title: string;
  isNew: boolean;
  current: string;
  // Open, where a pick applies, in the place the pick shows folded.
  scope?: string;
  // The knob it is, where the user changed it: a dot, and Reset on the row.
  path?: string;
  sheet?: { on: () => void };
}) {
  const open = () => props.c.isOpen(props.id);
  const changed = () => !!props.path && props.c.changed(props.path);
  return (
    <div class="chg-h">
      <button
        type="button"
        class="chg-fold"
        aria-expanded={open()}
        onClick={() => props.c.toggle(props.id)}
      >
        <b>{props.title}</b>
        <Show when={props.isNew}>
          <NewDot />
        </Show>
        <Show when={changed()}>
          <ChangedDot />
        </Show>
        <span class="chg-cur" classList={{ scope: open() }}>
          {open() ? (props.scope ?? "") : props.current}
        </span>
      </button>
      <Show when={changed() && !readonly()}>
        <ResetButton c={props.c} path={props.path!} label={props.title} />
      </Show>
      <Show when={open() && props.sheet}>
        {(cmp) => (
          <button type="button" class="chg-cmp" title="Open the Sheet" onClick={() => cmp().on()}>
            <Icon name="grid" />
            Sheet
          </button>
        )}
      </Show>
      <button
        type="button"
        class="chg-chev"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => props.c.toggle(props.id)}
      >
        <Icon name={open() ? "up" : "down"} />
      </button>
    </div>
  );
}

// Keep and Rule out, in a tile's corner while the pointer is on it (always while kept).
function TileMarks(props: {
  label: string;
  kept: boolean;
  keep?: () => void;
  ruleOut?: () => void;
}) {
  return (
    <span class="cht-m">
      <Show when={props.keep}>
        {(keep) => (
          <button
            type="button"
            class="ib"
            classList={{ on: props.kept }}
            aria-pressed={props.kept}
            aria-label={`Keep ${props.label}`}
            title="Keep"
            onClick={(e) => {
              e.stopPropagation();
              keep()();
            }}
          >
            <Icon name="bookmark" />
          </button>
        )}
      </Show>
      <Show when={props.ruleOut}>
        {(out) => (
          <button
            type="button"
            class="ib"
            aria-label={`Rule out ${props.label}`}
            title="Rule out"
            onClick={(e) => {
              e.stopPropagation();
              out()();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </Show>
    </span>
  );
}

// A knob's values as chips, by name: a mouse on one shows it on the stage, full size and at
// once, which no picture at tile size could; a click sets it. The Sheet is where values are
// pictured side by side.
function KnobGroup(props: { c: Choices; g: ChoiceGroup }) {
  const c = props.c;
  // Where focus goes once the value it was on is ruled out.
  let fold: HTMLButtonElement | undefined;
  const id = () => knobGroup(props.g.path);
  const open = () => c.isOpen(id());
  return (
    <section class="chg" classList={{ shut: !open() }} data-knob-row={props.g.path}>
      <GroupHead
        c={c}
        id={id()}
        title={props.g.label}
        isNew={c.isNew(props.g.path)}
        current={c.valueLabel(props.g)}
        scope={c.scope(props.g.path)}
        path={props.g.path}
        sheet={c.canCompare(props.g.path) ? { on: () => c.compare(props.g.path) } : undefined}
      />
      <Show when={open()}>
        <div class="chips-row" role="group" aria-label={props.g.label}>
          <For each={c.shown(props.g)}>
            {(v) => (
              <span class="chc-w">
                <button
                  type="button"
                  class="chc"
                  classList={{ on: c.isPicked(props.g.path, v.value) }}
                  aria-pressed={c.isPicked(props.g.path, v.value)}
                  disabled={readonly()}
                  onPointerEnter={(e) => e.pointerType === "mouse" && c.preview(props.g, v)}
                  onPointerLeave={(e) =>
                    e.pointerType === "mouse" && c.unpreview(props.g.path, v.value)
                  }
                  onFocus={() => c.preview(props.g, v)}
                  onBlur={() => c.unpreview(props.g.path, v.value)}
                  onClick={() => c.pick(props.g.path, v.value)}
                >
                  {v.label}
                </button>
                {/* One press rules it out: it waits under Ruled out to restore, so nothing
                    needs confirming or undoing, and nothing a pointer does can cancel it. */}
                <Show when={c.canRuleOut(props.g, v)}>
                  <button
                    type="button"
                    class="chc-x"
                    aria-label={`Rule out ${v.label}`}
                    title="Rule out"
                    onClick={() =>
                      void c.ruleOut(props.g, v).then(() => fold?.focus({ preventScroll: true }))
                    }
                  >
                    <Icon name="close" />
                  </button>
                </Show>
              </span>
            )}
          </For>
        </div>
        <RuledOut c={c} g={props.g} ref={(el) => (fold = el)} />
      </Show>
    </section>
  );
}

// A group's ruled-out values, folded at its end, each to restore: the Sheet's deleted
// column, so restoring one here restores it there.
function RuledOut(props: { c: Choices; g: ChoiceGroup; ref: (el: HTMLButtonElement) => void }) {
  const c = props.c;
  const [unfold, setUnfold] = createSignal(false);
  return (
    <Show when={c.ruledOut(props.g).length}>
      <button
        type="button"
        class="lm-fold chg-ruled"
        aria-expanded={unfold()}
        ref={props.ref}
        onClick={() => setUnfold(!unfold())}
      >
        {`Ruled out · ${c.ruledOut(props.g).length}`}
      </button>
      <Show when={unfold()}>
        <For each={c.ruledOut(props.g)}>
          {(v) => (
            <div class="lm-archived">
              <span class="lm-arch-text">{v.label}</span>
              <Show when={!readonly()}>
                <button type="button" class="vrestore" onClick={() => c.restore(props.g, v)}>
                  Restore
                </button>
              </Show>
            </div>
          )}
        </For>
      </Show>
    </Show>
  );
}

function TileShell(props: {
  label: string;
  on: boolean;
  kept: boolean;
  title?: string;
  class?: string;
  onEnter: () => void;
  onLeave: () => void;
  onPick: () => void;
  marks?: { keep?: () => void; ruleOut?: () => void };
  hold?: JSX.HTMLAttributes<HTMLDivElement>;
  children?: JSX.Element;
  extra?: JSX.Element;
  // Over the tile and outside its button, for a control of its own.
  over?: JSX.Element;
}) {
  return (
    <div
      class="cht-w"
      classList={{ kept: props.kept }}
      onPointerEnter={(e) => e.pointerType === "mouse" && props.onEnter()}
      onPointerLeave={(e) => e.pointerType === "mouse" && props.onLeave()}
      {...props.hold}
    >
      <button
        type="button"
        class={`cht ${props.class ?? ""}`}
        classList={{ on: props.on }}
        aria-pressed={props.on}
        title={props.title ?? props.label}
        disabled={readonly()}
        onClick={() => props.onPick()}
      >
        {props.children}
        <span class="cht-l">
          <span class="cht-name">{props.label}</span>
          {props.extra}
        </span>
      </button>
      <Show when={props.marks && (props.marks.keep || props.marks.ruleOut)}>
        <TileMarks
          label={props.label}
          kept={props.kept}
          keep={props.marks!.keep}
          ruleOut={props.marks!.ruleOut}
        />
      </Show>
      {props.over}
    </div>
  );
}

function ColourRow(props: { c: Choices; g: ChoiceGroup }) {
  const c = props.c;
  return (
    <section class="chg row" data-knob-row={props.g.path}>
      <div class="chg-h">
        <span class="chg-title">
          <b>{props.g.label}</b>
          <Show when={c.isNew(props.g.path)}>
            <NewDot />
          </Show>
          <Show when={c.changed(props.g.path)}>
            <ChangedDot />
          </Show>
          <Show when={c.scope(props.g.path)}>
            {(where) => <span class="chg-scope">{where()}</span>}
          </Show>
          <Show when={c.changed(props.g.path) && !readonly()}>
            <ResetButton c={c} path={props.g.path} label={props.g.label} />
          </Show>
        </span>
        <span class="chg-sws" role="group" aria-label={props.g.label}>
          <For each={c.shown(props.g).filter((v) => safeColor(v.value))}>
            {(v) => (
              <button
                type="button"
                classList={{ on: c.isPicked(props.g.path, v.value) }}
                aria-pressed={c.isPicked(props.g.path, v.value)}
                aria-label={v.label}
                title={v.label}
                disabled={readonly()}
                style={{ "background-color": v.value }}
                onPointerEnter={(e) => e.pointerType === "mouse" && c.preview(props.g, v)}
                onPointerLeave={(e) =>
                  e.pointerType === "mouse" && c.unpreview(props.g.path, v.value)
                }
                onClick={() => c.pick(props.g.path, v.value)}
              />
            )}
          </For>
        </span>
      </div>
    </section>
  );
}

// Each alternative's newest version still shown, in the order the state lists them.
function newestOf(s: DesignScreenState, alternative: string): VersionStep | undefined {
  return s
    .steps()
    .filter((x) => x.alternative === alternative && !x.hidden)
    .at(-1);
}

// The state's alternatives, first and as a list: each a row with its poster and name, what
// the agent says it is in the row's title and the version caption on stage.
// Read as a question's answers are: a mouse on one previews it, a rest holds it on stage, a
// click puts it on stage, and the agent's suggestion wears an answer's mark. On an idea
// that picks one, the circle at the row's end picks the alternative in every state it has
// (it waits for Send, which says so) and the ✕ beside it takes it out of them all; a row
// that draws what an earlier one draws here says so, dimmed. On a Set a click makes the
// item Main, as before. Archived ones fold under "Archived · N" to bring back.
function AlternativesGroup(props: { s: DesignScreenState; c: Choices }) {
  const s = props.s;
  const c = props.c;
  const here = createMemo(() => s.alternatives().filter((v) => v.state === s.activeState()));
  const used = () => s.inUse()?.alternative;
  const suggested = () => recommendedAlternative(s.design()?.asks ?? [], s.activeState());
  const title = () =>
    s.design()?.variants ? "Variants" : s.design()?.set ? "Set" : "Alternatives";
  // Drawn the same as an earlier live alternative of the state, each at its newest version.
  const sameAs = (v: AlternativeView) => {
    const newest = (x: AlternativeView) => s.frameVersionOf(x) === x.version;
    if (!v.draws || !isLive(v.status) || !newest(v)) return null;
    const first = here().find((x) => isLive(x.status) && x.draws === v.draws && newest(x));
    return first && first.alternative !== v.alternative ? first : null;
  };
  return (
    <section class="chg" classList={{ shut: !c.isOpen(ALTERNATIVES_GROUP) }}>
      <GroupHead
        c={c}
        id={ALTERNATIVES_GROUP}
        title={title()}
        isNew={false}
        current={alternativeName(c.frame()?.alternative ?? "")}
        sheet={c.alternativesCompare() ? { on: () => c.compareAlternatives() } : undefined}
      />
      <Show when={c.isOpen(ALTERNATIVES_GROUP)}>
        <div class="chg-tiles alts">
          {/* One just archived keeps its place a moment, as its ghost. */}
          <For each={here().filter((v) => isLive(v.status) || s.ghostOn(v.state, v.alternative))}>
            {(v) => {
              const step = () => newestOf(s, v.alternative);
              const key = () => `alternative:${v.alternative}`;
              // Without the preview: the tile under the pointer is not yet the one on stage.
              const onStage = () => s.alternativeFor(v.state, false)?.alternative === v.alternative;
              // Kept is the frame's own mark, not a value of it kept in a choice group.
              const mark = () =>
                s.frameMark(v.state, v.alternative) === "main"
                  ? "main"
                  : s.markOf({ state: v.state, alternative: v.alternative });
              const show = () => {
                const st = step();
                if (st) s.showVersion(st);
              };
              const hold = createHold({
                onEnter: () =>
                  s.setHoveredPreview({ key: key(), alternative: v.alternative, state: v.state }),
                onLeave: () => s.hoveredPreview()?.key === key() && s.setHoveredPreview(null),
                onHold: () => show,
                held: onStage,
              });
              // Its poster, the one picture of its version already taken: the panel asks for
              // none of its own, and the stage shows it as it stands.
              const poster = () => {
                const id = posterShown(step()?.poster);
                return id ? assetUrl(id) : null;
              };
              const canKeep = () => canFrame(s, "keep", { v });
              const canOut = () => canFrame(s, "delete", { v });
              // Picked as a whole alternative, from the row's end.
              const whole = () => picksAlternative(s, { v });
              const canPick = () => whole() && canFrame(s, "main", { v });
              const decided = () => v.status === "inUse" && !s.pendingPicks().length;
              const same = () => sameAs(v);
              return (
                <Show
                  when={!s.ghostOn(v.state, v.alternative)}
                  fallback={<ArchivedGhost s={s} line={s.ghost()!} />}
                >
                  <TileShell
                    label={alternativeName(v.alternative)}
                    class={same() ? "alt same" : "alt"}
                    on={!whole() && mark() === "main"}
                    kept={!whole() && mark() === "keep"}
                    title={[
                      suggested() === v.alternative ? "Suggested by the agent" : "",
                      same() ? `Same as ${alternativeName(same()!.alternative)} here` : "",
                      v.description || alternativeName(v.alternative),
                    ]
                      .filter(Boolean)
                      .join(": ")}
                    onEnter={() => undefined}
                    onLeave={() => undefined}
                    hold={hold.on}
                    onPick={() => {
                      hold.stop();
                      show();
                      if (!whole()) runFrameAction(s, "main", { v });
                    }}
                    marks={
                      whole()
                        ? undefined
                        : {
                            keep: canKeep() ? () => runFrameAction(s, "keep", { v }) : undefined,
                            ruleOut: canOut()
                              ? () => runFrameAction(s, "delete", { v })
                              : undefined,
                          }
                    }
                    extra={
                      <Show when={!whole() && used() === v.alternative}>
                        <small>In use</small>
                      </Show>
                    }
                    over={
                      <Show when={whole() && (canPick() || canOut() || decided())}>
                        <span class="altr">
                          <Show when={canOut()}>
                            <button
                              type="button"
                              class="ib altr-x"
                              aria-label={`Not ${alternativeName(v.alternative)}`}
                              title="Not this"
                              onClick={() => runFrameAction(s, "delete", { v })}
                            >
                              <Icon name="close" />
                            </button>
                          </Show>
                          <Show
                            when={!decided()}
                            fallback={
                              <span class="altr-pk done" role="img" aria-label="Decided">
                                <Icon name="check" />
                              </span>
                            }
                          >
                            <Show when={canPick()}>
                              <button
                                type="button"
                                class="altr-pk"
                                classList={{ on: mark() === "main" }}
                                aria-pressed={mark() === "main"}
                                aria-label={`Pick ${alternativeName(v.alternative)}`}
                                title={mark() === "main" ? "Your pick: goes with Send" : "Pick"}
                                onClick={() => runFrameAction(s, "main", { v })}
                              />
                            </Show>
                          </Show>
                        </span>
                      </Show>
                    }
                  >
                    <span
                      class="cht-at"
                      classList={{ held: onStage(), resting: hold.resting() }}
                      aria-hidden="true"
                    />
                    <PosterPic url={poster()} keep />
                    <Show when={same()}>
                      <i class="altp-eq" aria-hidden="true">
                        =
                      </i>
                    </Show>
                    {/* One corner, one mark: once it is the Main, the suggestion has been
                        answered. */}
                    <Show
                      when={!whole() && mark() === "main"}
                      fallback={
                        <Show when={suggested() === v.alternative}>
                          <i class="altp-pick" aria-hidden="true" />
                        </Show>
                      }
                    >
                      <i class="altp-main" aria-hidden="true">
                        <Icon name="star" />
                      </i>
                    </Show>
                    <span class="sr-only">
                      {[
                        onStage() ? "on stage" : "",
                        suggested() === v.alternative ? "suggested by the agent" : "",
                        same() ? `same as ${alternativeName(same()!.alternative)} here` : "",
                        decided() ? "decided" : mark() === "main" ? "picked" : mark() ? "kept" : "",
                      ]
                        .filter(Boolean)
                        .map((x) => `, ${x}`)
                        .join("")}
                    </span>
                  </TileShell>
                </Show>
              );
            }}
          </For>
        </div>
        <ArchivedAlternatives s={s} />
      </Show>
    </section>
  );
}

// The state's archived alternatives, folded: each with why it went, which can be written or
// changed here at any time, and Restore. In the Choices panel, and a phone's History.
export function ArchivedAlternatives(props: { s: DesignScreenState }) {
  const s = props.s;
  const [unfold, setUnfold] = createSignal(false);
  const archived = () =>
    s.alternatives().filter((v) => v.state === s.activeState() && !isLive(v.status));
  return (
    <Show when={archived().length}>
      <button
        type="button"
        class="lm-fold"
        aria-expanded={unfold()}
        onClick={() => setUnfold(!unfold())}
      >
        {`Archived · ${archived().length}`}
      </button>
      <Show when={unfold()}>
        <For each={archived()}>
          {(v) => (
            <div class="lm-archived" title={v.description}>
              <span class="lm-arch-text">
                <span>{alternativeName(v.alternative)}</span>
                <Show when={v.archiveReason}>{(why) => <span class="lm-why">{why()}</span>}</Show>
              </span>
              <Show when={!readonly()}>
                <Reason
                  value={v.archiveReason ?? null}
                  link
                  onSave={(why) => s.saveArchiveReason(v.alternative, why, v.state)}
                />
                <button
                  type="button"
                  class="vrestore"
                  onClick={() =>
                    void s
                      .restoreAlternative(v.alternative, [v.state])
                      .then(() => s.setToast({ text: `Restored ${v.alternative}` }))
                  }
                >
                  Restore
                </button>
              </Show>
            </div>
          )}
        </For>
      </Show>
    </Show>
  );
}

// With no poster yet its place stays, so every row lines up and the marks have their corner.
function PosterPic(props: { url: string | null; keep?: boolean }) {
  return (
    <Show
      when={props.url}
      fallback={
        <Show when={props.keep}>
          <span class="cht-pic" aria-hidden="true" />
        </Show>
      }
    >
      {(u) => (
        <span class="cht-pic">
          <img src={u()} alt="" loading="lazy" decoding="async" draggable={false} />
        </span>
      )}
    </Show>
  );
}
