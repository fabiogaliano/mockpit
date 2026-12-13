// All: every alternative across every state at once, in Focus, in place of the one frame.
// Alternatives down, states across in the design's order, each cell the still its version
// already has (the grid asks for none). A cell that draws what an earlier alternative draws
// in that state steps back and says which, so what differs is what is left to look at. A
// row is picked and let go as the panel's row is, as a whole alternative; a click on a cell
// opens it on the stage.

import { createMemo, For, Show } from "solid-js";
import { isLive } from "../../server/types.ts";
import { type AlternativeView, assetUrl, surfaceUrl } from "./api.ts";
import { canFrame, picksAlternative, runFrameAction } from "./frameActions.ts";
import { Icon } from "./icons.tsx";
import { alternativeName, posterOfSurfaces } from "./logic.ts";
import type { DesignScreenState } from "./state.ts";
import { frameMode, posterShown } from "./systemRev.ts";
import { Thumb } from "./Thumb.tsx";

// A phone's still is narrow: more of them fit across.
const NARROW = 520;

export function AllGrid(props: { s: DesignScreenState; onOpen: () => void }) {
  const s = props.s;
  const cols = () => s.states();
  const live = createMemo(() => s.alternatives().filter((v) => isLive(v.status)));
  // Each name once, in the order they were made.
  const rows = createMemo(() => [...new Set(live().map((v) => v.alternative))]);
  const cell = (name: string, state: string | null) =>
    live().find((v) => v.alternative === name && v.state === state);
  const poster = (v: AlternativeView) => {
    const id = posterShown(posterOfSurfaces(v.surfaces).poster);
    return id ? assetUrl(id) : null;
  };
  // With no still yet, the page itself, small: as the states list pictures a state.
  const liveSrc = (v: AlternativeView) => {
    const i = v.surfaces.findIndex((y) => y.kind === "html");
    return i >= 0
      ? surfaceUrl(v.postId, i, {
          version: s.frameVersionOf(v),
          mode: frameMode(),
          e: v.instancesKey,
          w: v.rewrites,
        })
      : null;
  };
  // The first alternative, in row order, that draws the same in this state.
  const sameAs = (v: AlternativeView) => {
    if (!v.draws) return null;
    const first = rows()
      .map((name) => cell(name, v.state))
      .find((x) => x?.draws === v.draws);
    return first && first.alternative !== v.alternative ? first : null;
  };
  const alike = (state: string | null) => {
    const here = live().filter((v) => v.state === state);
    return here.length > 1 && here.every((v) => v.draws && v.draws === here[0].draws);
  };
  const open = (v: AlternativeView) => {
    s.showState(v.state);
    s.chooseAlternative(v.alternative);
    props.onOpen();
  };
  // A row's own frame to act through: the one on stage where it has one, else its first.
  const frameOf = (name: string) =>
    cell(name, s.activeState()) ?? live().find((v) => v.alternative === name);
  return (
    <div
      class="allg"
      classList={{ narrow: s.frameW() <= NARROW }}
      role="grid"
      aria-label="Every alternative, state by state"
      style={{ "--allg-cols": cols().length }}
    >
      <div class="allg-grid">
        <span class="allg-corner" aria-hidden="true" />
        <For each={cols()}>
          {(state, n) => (
            <div class="allg-col" role="columnheader">
              <Show when={state !== null}>
                <span class="allg-n">{n() + 1}</span>
                <b>{state}</b>
              </Show>
              <Show when={s.askedIn(state) > 0}>
                <i class="ftab-q" role="img" aria-label="A question is waiting" />
              </Show>
              <Show when={alike(state)}>
                <small>same in all</small>
              </Show>
            </div>
          )}
        </For>
        <For each={rows()}>
          {(name) => {
            const f = () => frameOf(name);
            const whole = () => !!f() && picksAlternative(s, { v: f()! });
            const picked = () => s.pickedAlternative(name);
            const decided = () =>
              !s.pendingPicks().length &&
              live().some((v) => v.alternative === name && v.status === "inUse");
            const canPick = () => whole() && canFrame(s, "main", { v: f()! });
            const canOut = () =>
              whole() && live().some((v) => v.alternative === name && v.status !== "inUse");
            return (
              <>
                <div
                  class="allg-row"
                  classList={{ picked: picked() || decided() }}
                  role="rowheader"
                >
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
                        classList={{ on: picked() }}
                        aria-pressed={picked()}
                        aria-label={`Pick ${alternativeName(name)}`}
                        title={picked() ? "Your pick: goes with Send" : "Pick"}
                        onClick={() => runFrameAction(s, "main", { v: f()! })}
                      />
                    </Show>
                  </Show>
                  <b>{alternativeName(name)}</b>
                  <Show when={canOut()}>
                    <button
                      type="button"
                      class="ib altr-x"
                      aria-label={`Not ${alternativeName(name)}`}
                      title="Not this"
                      onClick={() => s.notThis(name)}
                    >
                      <Icon name="close" />
                    </button>
                  </Show>
                </div>
                <For each={cols()}>
                  {(state) => (
                    <Show
                      when={cell(name, state)}
                      fallback={
                        <span
                          class="allg-cell none"
                          role="gridcell"
                          title={`${alternativeName(name)} has no ${state ?? "frame"}`}
                        >
                          –
                        </span>
                      }
                    >
                      {(v) => (
                        <button
                          type="button"
                          class="allg-cell"
                          classList={{ same: !!sameAs(v()), picked: picked() || decided() }}
                          role="gridcell"
                          title={
                            sameAs(v())
                              ? `Same as ${alternativeName(sameAs(v())!.alternative)} here`
                              : v().description || alternativeName(name)
                          }
                          onClick={() => open(v())}
                        >
                          <Show
                            when={poster(v())}
                            fallback={
                              <Show
                                when={liveSrc(v())}
                                fallback={<span class="allg-wait">No still yet</span>}
                              >
                                {(u) => (
                                  <span class="allg-live">
                                    <Thumb src={u()} width={s.frameW()} fit whole />
                                  </span>
                                )}
                              </Show>
                            }
                          >
                            {(u) => (
                              <img
                                src={u()}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                draggable={false}
                              />
                            )}
                          </Show>
                          <Show when={sameAs(v())}>
                            {(first) => (
                              <span class="allg-eq">{`= ${alternativeName(first().alternative)}`}</span>
                            )}
                          </Show>
                        </button>
                      )}
                    </Show>
                  )}
                </For>
              </>
            );
          }}
        </For>
      </div>
    </div>
  );
}
