/**
 * A task shown over the terminal UI: `taskDetail`'s markdown in a framed window that scrolls. Opened by a click on a
 * task's row of the waves widget and by `/factory show <id>`; `orchestrator [plan]` shows a plan's orchestrator (`orchestratorDetail`).
 *
 * - Keys: j or ↑ up, k or ↓ down, PgUp PgDn, Home End; h and l the previous and next task of `ids`; Esc or q closes
 */
import { getMarkdownTheme, type ExtensionContext, type Theme } from "@earendil-works/pi-coding-agent";
import { Markdown, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { callAction, type OrchestratorView, type TaskView, type TimelineEntry } from "../core.ts";
import { orchestratorDetail, taskDetail } from "../task-detail.ts";

/** The part of the terminal's height the window takes. */
const HEIGHT = 0.85;
/** Columns between the frame and the text. */
const PADDING = 2;
/** Frame, padding line above and below, the footer. */
const CHROME_ROWS = 4;

type Shown = { id: string; title: string; text: string };

/** `orchestrator [wave id]`: the orchestrator of the wave (id or unique prefix), or the only one among the open waves. */
async function loadOrchestrator(id: string): Promise<Shown> {
  const wave = id.slice("orchestrator".length).trim();
  const { orchestrators } = (await callAction("waves.list", { open: true })) as { orchestrators: OrchestratorView[] };
  const matching = orchestrators.filter((orchestrator) => orchestrator.wave.startsWith(wave));
  const [orchestrator] = matching;
  if (orchestrator === undefined || matching.length > 1) throw new Error(`no single orchestrator${wave === "" ? "" : ` of wave ${wave}`} among the open waves (${orchestrators.map((each) => each.wave.slice(0, 8)).join(", ") || "none"})`);
  return { id, title: `Orchestrator of wave ${orchestrator.tag}`, text: orchestratorDetail(orchestrator) };
}

async function load(id: string): Promise<Shown> {
  if (id === "orchestrator" || id.startsWith("orchestrator ")) return loadOrchestrator(id);
  const view = (await callAction("tasks.get", { id })) as TaskView;
  const { entries } = (await callAction("tasks.timeline", { id: view.id })) as { entries: TimelineEntry[] };
  return { id: view.id, title: view.title, text: taskDetail(view, entries) };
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

/** Shows task `id` (or a unique prefix); h and l step through `ids`. Resolves once the window is closed. */
export async function showTask(ctx: ExtensionContext, id: string, ids: readonly string[] = []): Promise<void> {
  const first = await load(id);
  await ctx.ui.custom<void>(
    (tui, theme, _keybindings, done) => {
      let shown = first;
      let body = new Markdown(shown.text, 0, 0, getMarkdownTheme());
      let top = 0;
      let last = 0;
      const page = () => Math.max(4, Math.floor(tui.terminal.rows * HEIGHT) - CHROME_ROWS);
      const scroll = (lines: number) => {
        top = Math.max(0, Math.min(last, top + lines));
        tui.requestRender();
      };
      const step = (by: number) => {
        const at = ids.indexOf(shown.id);
        const next = ids[at + by];
        if (at < 0 || next === undefined) return;
        load(next)
          .then((loaded) => {
            shown = loaded;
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
          const at = ids.indexOf(shown.id);
          const place = at < 0 ? "" : ` · task ${at + 1}/${ids.length}`;
          const footer = `j k scroll · h l task · Esc closes · ${top + 1}-${top + visible.length}/${lines.length}${place}`;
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
