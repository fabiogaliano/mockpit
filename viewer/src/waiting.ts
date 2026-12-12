// What still waits on the user across a project, for a phone: the designs with a question
// open, and the ideas with several alternatives and none in use. The Board's Needs you
// lists questions alone, since its covers show the rest; a phone has no Board in view,
// so its list holds both and a Send or a Use moves on to the next of them.

import { createMemo, createResource, createSignal, onCleanup, onMount } from "solid-js";
import { isLive } from "../../server/types.ts";
import { api, subscribe, type TreeNode } from "./api.ts";
import { host } from "./host.ts";

export interface Waiting {
  slug: string;
  title: string;
  why: "question" | "pick";
}

// An idea whose pick is still to make: something to choose between, and nothing chosen.
const unpicked = (n: TreeNode) =>
  n.kind === "idea" &&
  !n.shortlist &&
  n.inUse.length === 0 &&
  n.ideaWork !== "inProduct" &&
  n.ideaWork !== "placement" &&
  n.states.some(
    (state) => n.alternatives.filter((v) => v.state === state && isLive(v.status)).length > 1,
  );

// Newest work first, as Needs you orders its questions.
export function waitingOn(tree: TreeNode[]): Waiting[] {
  return tree
    .filter((n) => !("leftAt" in n && n.leftAt))
    .flatMap((n): (Waiting & { at: string })[] => {
      const why = n.open > 0 ? "question" : unpicked(n) ? "pick" : null;
      return why ? [{ slug: n.slug, title: n.title, why, at: n.updatedAt }] : [];
    })
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .map(({ slug, title, why }) => ({ slug, title, why }));
}

export type WaitingList = ReturnType<typeof createWaiting>;

export function createWaiting(project: () => string) {
  const [rev, setRev] = createSignal(0);
  const [tree, { refetch }] = createResource(
    () => [project(), rev()] as const,
    ([p]) => api.tree(p).catch(() => null),
  );
  onMount(() => {
    let timer = 0;
    const stop = subscribe((e) => {
      if (!("project" in e) || e.project !== project()) return;
      host().window.clearTimeout(timer);
      timer = host().window.setTimeout(() => setRev(rev() + 1), 400);
    });
    onCleanup(() => {
      stop();
      host().window.clearTimeout(timer);
    });
  });
  // The last list read stays up while the next loads, so the count never blinks to nothing.
  const list = createMemo<Waiting[]>((was) => {
    const t = tree.latest;
    return t ? waitingOn(t.tree) : was;
  }, []);
  // As it stands on the server now: what a Send or a Use just changed is in it.
  const fresh = async () => {
    const t = await refetch();
    return t ? waitingOn(t.tree) : list();
  };
  return { list, fresh };
}
