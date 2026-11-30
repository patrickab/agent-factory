/**
 * A detail over the terminal UI, in a framed window that scrolls: a task (`taskDetail`), a wave's orchestrator
 * (`orchestratorDetail`) or reviewer (`reviewerDetail`), a plan's planner (`plannerDetail`) or architect (`architectDetail`), a plan's pending changes (`pendingDetail`). Opened by a click on a
 * row of the waves widget (`TreeRow.detail`) and by `/factory show` (`detailTarget`). Reads with existing actions only.
 *
 * - Keys: j or ↑ up, k or ↓ down, PgUp PgDn, Home End; h and l the previous and next of `targets`; Esc or q closes
 */
import { getMarkdownTheme, type ExtensionContext, type Theme } from "@earendil-works/pi-coding-agent";
import { Markdown, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { callAction, type OrchestratorView, type TaskView, type TimelineEntry } from "../core.ts";
import type { ExecutionPlan, PlannedState } from "../execution-plan.ts";
import type { PlanChange } from "../plan-file.ts";
import { readArchitectLog } from "../architect.ts";
import { architectDetail, orchestratorDetail, pendingDetail, plannerDetail, reviewerDetail, taskDetail } from "../task-detail.ts";
import type { TreeRow } from "../view-rows.ts";
import type { WaveTaskReview, WaveView } from "../waves.ts";

/** The part of the terminal's height the window takes. */
const HEIGHT = 0.85;
/** Columns between the frame and the text. */
const PADDING = 2;
/** Frame, padding line above and below, the footer. */
const CHROME_ROWS = 4;

/** What a detail window shows. `name`: the name of the row that opened it, in full; absent when no row did (`/factory show`). */
export type DetailTarget = (NonNullable<TreeRow["detail"]> | { kind: "pending"; id: string }) & { name?: string };

type Shown = { title: string; text: string };

type WaveDetail = Pick<WaveView, "id" | "tag" | "reviews"> & { taskReviews: WaveTaskReview[] };

/** The target `/factory show <text>` names: `<task id>`, `orchestrator [wave id]`, `reviewer <wave id>`, `planner <plan store>`, `architect <plan store>`, `pending <plan store>`. */
export function detailTarget(text: string): DetailTarget {
  const [word = "", ...rest] = text.trim().split(/\s+/);
  const id = rest.join(" ");
  if (word === "orchestrator" || word === "reviewer" || word === "planner" || word === "architect" || word === "pending") return { kind: word, id };
  return { kind: "task", id: word };
}

async function readWave(id: string): Promise<WaveDetail> {
  return ((await callAction("waves.get", { id })) as { wave: WaveDetail }).wave;
}

/** With a wave id: that wave's orchestrator, finished or not. Without: the only one among the open waves. */
async function loadOrchestrator(id: string): Promise<Shown> {
  if (id !== "") {
    const wave = await readWave(id);
    const { orchestrators } = (await callAction("waves.list", { tag: wave.tag })) as { orchestrators: OrchestratorView[] };
    const orchestrator = orchestrators.find((each) => each.wave === wave.id);
    if (orchestrator === undefined) throw new Error(`wave ${wave.tag} (${wave.id.slice(0, 8)}) has no orchestrator`);
    return { title: `Orchestrator of wave ${orchestrator.tag}`, text: orchestratorDetail(orchestrator) };
  }
  const { orchestrators } = (await callAction("waves.list", { open: true })) as { orchestrators: OrchestratorView[] };
  const [orchestrator] = orchestrators;
  if (orchestrator === undefined || orchestrators.length > 1) throw new Error(`no single orchestrator among the open waves (${orchestrators.map((each) => each.wave.slice(0, 8)).join(", ") || "none"})`);
  return { title: `Orchestrator of wave ${orchestrator.tag}`, text: orchestratorDetail(orchestrator) };
}

async function loadReviewer(id: string): Promise<Shown> {
  const wave = await readWave(id);
  return { title: `Reviewer of wave ${wave.tag}`, text: reviewerDetail(wave) };
}

async function loadPlanner(store: string): Promise<Shown> {
  const { execution } = (await callAction("plans.get", { plan: store })) as { execution: { at: string; by: ExecutionPlan["by"]; waves: PlannedState[] } | null };
  return { title: `Planner of ${store}`, text: plannerDetail(store, execution) };
}

async function loadArchitect(store: string): Promise<Shown> {
  return { title: `Architect of ${store}`, text: architectDetail(store, await readArchitectLog(store)) };
}

async function loadPending(store: string): Promise<Shown> {
  const { changes } = (await callAction("plans.pending", { plan: store })) as { changes: PlanChange[] };
  return { title: `Pending changes of ${store}`, text: pendingDetail(store, changes) };
}

async function loadTask(id: string, name?: string): Promise<Shown> {
  const view = (await callAction("tasks.get", { id })) as TaskView;
  const { entries } = (await callAction("tasks.timeline", { id: view.id })) as { entries: TimelineEntry[] };
  return { title: view.title, text: taskDetail(view, entries, name) };
}

function load(target: DetailTarget): Promise<Shown> {
  if (target.kind === "orchestrator") return loadOrchestrator(target.id);
  if (target.kind === "reviewer") return loadReviewer(target.id);
  if (target.kind === "planner") return loadPlanner(target.id);
  if (target.kind === "architect") return loadArchitect(target.id);
  if (target.kind === "pending") return loadPending(target.id);
  return loadTask(target.id, target.name);
}

/** `lines` inside a rounded frame `width` wide, `title` in its top edge and `footer` in its bottom one. */
function framed(theme: Theme, lines: readonly string[], width: number, title: string, footer: string): string[] {
  const inner = width - 2;
  const edge = (left: string, text: string, right: string) => {
    const label = text === "" ? "" : truncateToWidth(` ${text} `, inner - 2);
    return theme.fg("accent", `${left}─`) + theme.fg("text", theme.bold(label)) + theme.fg("accent", `${"─".repeat(Math.max(0, inner - 1 - visibleWidth(label)))}${right}`);
  };
  const side = theme.fg("accent", "│");
  const body = lines.map((line) => {
    const cut = truncateToWidth(line, inner - 2 * PADDING);
    return `${side}${" ".repeat(PADDING)}${cut}${" ".repeat(Math.max(0, inner - 2 * PADDING - visibleWidth(cut)))}${" ".repeat(PADDING)}${side}`;
  });
  const blank = `${side}${" ".repeat(inner)}${side}`;
  return [edge("╭", title, "╮"), blank, ...body, blank, edge("╰", "", "╯"), theme.fg("dim", truncateToWidth(` ${footer}`, width))];
}

/** Shows `target`; h and l step through `targets` (the rows the widget draws that have a detail, in their order). Resolves once the window is closed. */
export async function showDetail(ctx: ExtensionContext, target: DetailTarget, targets: readonly DetailTarget[] = []): Promise<void> {
  const first = await load(target);
  await ctx.ui.custom<void>(
    (tui, theme, _keybindings, done) => {
      let shown = first;
      let at = targets.findIndex((each) => each.kind === target.kind && each.id === target.id);
      let body = new Markdown(shown.text, 0, 0, getMarkdownTheme());
      let top = 0;
      let last = 0;
      const page = () => Math.max(4, Math.floor(tui.terminal.rows * HEIGHT) - CHROME_ROWS);
      const scroll = (lines: number) => {
        top = Math.max(0, Math.min(last, top + lines));
        tui.requestRender();
      };
      const step = (by: number) => {
        const next = targets[at + by];
        if (at < 0 || next === undefined) return;
        load(next)
          .then((loaded) => {
            shown = loaded;
            at += by;
            body = new Markdown(shown.text, 0, 0, getMarkdownTheme());
            top = 0;
            tui.requestRender();
          })
          .catch((error: unknown) => ctx.ui.notify(`factory: ${error instanceof Error ? error.message : String(error)}`, "error"));
      };
      return {
        render(width: number) {
          const lines = body.render(width - 2 - 2 * PADDING);
          last = Math.max(0, lines.length - page());
          top = Math.min(top, last);
          const visible = lines.slice(top, top + page());
          const place = at < 0 ? "" : ` · ${at + 1}/${targets.length}`;
          const footer = `j k scroll · h l previous next · Esc closes · ${top + 1}-${top + visible.length}/${lines.length}${place}`;
          return framed(theme, visible, width, shown.title, footer);
        },
        handleInput(data: string) {
          if (matchesKey(data, "escape") || data === "q") done();
          else if (data === "j" || matchesKey(data, "up")) scroll(-1);
          else if (data === "k" || matchesKey(data, "down")) scroll(1);
          else if (data === "h") step(-1);
          else if (data === "l") step(1);
          else if (matchesKey(data, "pageUp")) scroll(-page());
          else if (matchesKey(data, "pageDown") || matchesKey(data, "space")) scroll(page());
          else if (matchesKey(data, "home")) scroll(-last);
          else if (matchesKey(data, "end")) scroll(last);
        },
        handleMouse(event: { type: string; wheelDelta?: number }) {
          if (event.type !== "wheel") return undefined;
          scroll(event.wheelDelta ?? 0);
          return { handled: true };
        },
        invalidate: () => body.invalidate(),
      };
    },
    { overlay: true, overlayOptions: { width: "80%", maxHeight: "90%", anchor: "center" } },
  );
}
