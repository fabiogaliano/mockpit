// A phone's top bar beside the way up and the name: the state as a picker under the name,
// what still waits on the user across the project, and one ⋯ holding everything that is
// not the choice at hand (versions, history, activity, spec, how it is viewed, the pages,
// archive). Each opens as a sheet from the bottom, where a thumb reaches.

import { createEffect, createSignal, For, type JSX, onCleanup, Show } from "solid-js";
import type { FlowStep } from "../../server/types.ts";
import type { FlowNav } from "./flowNav.ts";
import { canDesign } from "./frameActions.ts";
import { readonly, root } from "./host.ts";
import { Icon, type IconName } from "./icons.tsx";
import { sameVersion } from "./logic.ts";
import { paletteNow, PalettePanel } from "./PaletteTool.tsx";
import { picksToUse } from "./PhoneFoot.tsx";
import { previewNow, PreviewPanel } from "./PreviewTool.tsx";
import { designPath, linkClick } from "./route.ts";
import { specShown } from "./Spec.tsx";
import type { DesignScreenState } from "./state.ts";
import type { Waiting, WaitingList } from "./waiting.ts";

export function PhoneSheet(props: { label: string; onClose: () => void; children: JSX.Element }) {
  createEffect(() => {
    const doc = root();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      props.onClose();
    };
    doc.addEventListener("keydown", onKey, true);
    onCleanup(() => doc.removeEventListener("keydown", onKey, true));
  });
  return (
    <div class="psheet-at">
      <div class="psheet-scrim" aria-hidden="true" onClick={() => props.onClose()} />
      <section class="psheet" role="dialog" aria-label={props.label}>
        <header class="psheet-hd">
          <b>{props.label}</b>
          <button type="button" class="ib" aria-label="Close" onClick={() => props.onClose()}>
            <Icon name="close" />
          </button>
        </header>
        <div class="psheet-body">{props.children}</div>
      </section>
    </div>
  );
}

// The state on stage, under the design's name: the device's own picker, which a thumb
// knows, in place of a row of tabs a swipe used to walk. A swipe now moves between
// alternatives.
export function StatePick(props: { nav: FlowNav }) {
  const nav = props.nav;
  const others = () => nav.outside();
  const emptied = () => nav.emptied();
  const total = () => nav.steps().length + others().length + emptied().length;
  const word = (x: FlowStep) =>
    `${nav.label(x)}${nav.owes(x) ? " · question" : nav.planned(x) ? " · not drawn" : ""}`;
  const onOther = (x: FlowStep) => x.state === nav.here().state;
  return (
    <Show when={total() > 1}>
      {/* The name and a chevron are what shows; the picker lies over them, unseen, so it
          is as wide as the name and not as its longest option. */}
      <label class="mstate">
        <span>{nav.label(nav.here())}</span>
        <Icon name="down" />
        <select
          aria-label={nav.flow() ? `Step of ${nav.name()}` : "State"}
          onChange={(e) => {
            const [kind, i] = e.currentTarget.value.split(":");
            const n = Number(i);
            if (kind === "s") nav.go(nav.steps()[n]!);
            else if (kind === "o") nav.go(others()[n]!);
            else nav.go({ design: nav.here().design, state: emptied()[n] ?? null });
          }}
        >
          <For each={nav.steps()}>
            {(x, i) => (
              <option value={`s:${i()}`} selected={i() === nav.at()}>
                {word(x)}
              </option>
            )}
          </For>
          <Show when={others().length}>
            <optgroup label="Other states">
              <For each={others()}>
                {(x, i) => (
                  <option value={`o:${i()}`} selected={nav.at() < 0 && onOther(x)}>
                    {nav.label(x)}
                  </option>
                )}
              </For>
            </optgroup>
          </Show>
          <Show when={emptied().length}>
            <optgroup label="Everything archived">
              <For each={emptied()}>{(m, i) => <option value={`e:${i()}`}>{m}</option>}</For>
            </optgroup>
          </Show>
        </select>
      </label>
    </Show>
  );
}

const WHY: Record<Waiting["why"], string> = { question: "Question", pick: "Pick one" };

// How many designs still wait, this one included, and the list of them one tap away.
export function WaitingButton(props: { waiting: WaitingList; project: string; slug: string }) {
  const [open, setOpen] = createSignal(false);
  const list = () => props.waiting.list();
  const href = (w: Waiting) => designPath(props.project, w.slug);
  return (
    <Show when={list().length}>
      <button
        type="button"
        class="mwait"
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-label={`${list().length} to decide`}
        onClick={() => setOpen(true)}
      >
        <span class="num">{list().length}</span>
        to decide
      </button>
      <Show when={open()}>
        <PhoneSheet label={`To decide · ${list().length}`} onClose={() => setOpen(false)}>
          <For each={list()}>
            {(w) => (
              <a
                class="psrow"
                href={href(w)}
                aria-current={w.slug === props.slug ? "page" : undefined}
                onClick={(e) => {
                  setOpen(false);
                  if (w.slug === props.slug) e.preventDefault();
                  else linkClick(e, href(w), true);
                }}
              >
                <span class="psrow-nm">{w.title}</span>
                <small>{w.slug === props.slug ? "Here" : WHY[w.why]}</small>
              </a>
            )}
          </For>
        </PhoneSheet>
      </Show>
    </Show>
  );
}

// Everything about the design that is not the choice at hand.
export function PhoneMore(props: {
  s: DesignScreenState;
  title: string;
  reading: boolean;
  onAbout: () => void;
  onPages: () => void;
  onCopyName: () => void;
  // Null where the design can't be archived from here.
  onArchive: (() => void) | null;
}) {
  const s = props.s;
  const [open, setOpen] = createSignal<"menu" | "palette" | "width" | null>(null);
  const close = () => setOpen(null);
  const palette = paletteNow(s);
  const preview = previewNow(s);
  // With nothing picked, Use takes the version on stage: an idea of one alternative has no
  // other way to be put in use, and the foot's button is Send until something is picked.
  const usable = () =>
    !readonly() &&
    !props.reading &&
    canDesign(s, "use") &&
    !picksToUse(s) &&
    !!s.onStage() &&
    !sameVersion(s.onStage(), s.inUse());
  const row = (icon: IconName, label: string, run: () => void, note?: string) => (
    <button
      type="button"
      class="psrow"
      onClick={() => {
        close();
        run();
      }}
    >
      <Icon name={icon} />
      <span class="psrow-nm">{label}</span>
      <Show when={note}>
        <small>{note}</small>
      </Show>
    </button>
  );
  return (
    <>
      <button
        type="button"
        class="ib"
        classList={{ on: !!open() }}
        aria-label={`More about ${props.title}`}
        aria-haspopup="dialog"
        aria-expanded={!!open()}
        onClick={() => setOpen("menu")}
      >
        <Icon name="more" />
      </button>
      <Show when={open() === "menu"}>
        <PhoneSheet label={props.title} onClose={close}>
          <Show when={usable()}>
            {row(
              "check",
              "Use this version",
              () => void s.use(),
              s.stageStep() ? s.nameOf(s.stageStep()!) : undefined,
            )}
          </Show>
          {row("versions", "Versions and history", () => s.setPanel("history"))}
          {row("thread", "Activity", () => s.setPanel("thread"))}
          <Show when={specShown(s)}>{row("spec", "Spec", () => s.setPanel("spec"))}</Show>
          <Show when={!props.reading && palette.current()}>
            <button type="button" class="psrow" onClick={() => setOpen("palette")}>
              <Icon name="palette" />
              <span class="psrow-nm">View in</span>
              <small>{`${palette.current()?.label}, ${palette.mode()}`}</small>
            </button>
          </Show>
          <Show when={!props.reading && preview.choosing()}>
            <button type="button" class="psrow" onClick={() => setOpen("width")}>
              <Icon name={preview.current().icon} />
              <span class="psrow-nm">Width</span>
              <small>{`${s.frameW()}px`}</small>
            </button>
          </Show>
          {row("info", "About", props.onAbout)}
          {row("menu", "Pages", props.onPages)}
          {row("copy", "Copy name", props.onCopyName)}
          <Show when={props.onArchive}>{(run) => row("archive", "Archive", run())}</Show>
        </PhoneSheet>
      </Show>
      <Show when={open() === "palette"}>
        <PhoneSheet label="View in" onClose={close}>
          <PalettePanel s={s} onDone={close} />
        </PhoneSheet>
      </Show>
      <Show when={open() === "width"}>
        <PhoneSheet label="Width" onClose={close}>
          <PreviewPanel s={s} qr={false} onDone={close} />
        </PhoneSheet>
      </Show>
    </>
  );
}
