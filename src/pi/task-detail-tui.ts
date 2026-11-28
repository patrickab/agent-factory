/**
 * A task shown over the terminal UI: `taskDetail`'s markdown in a window that scrolls. Opened by a click on a task's
 * row of the waves widget and by `/factory show <id>`; Esc or q closes it.
 */
import { getMarkdownTheme, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Markdown, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { callAction, type TaskView, type TimelineEntry } from "../core.ts";
import { taskDetail } from "../task-detail.ts";

/** The part of the terminal's height the window takes. */
const HEIGHT = 0.8;

/** Reads task `id` (or a unique prefix) and shows it; resolves once the window is closed. */
export async function showTask(ctx: ExtensionContext, id: string): Promise<void> {
  const view = (await callAction("tasks.get", { id })) as TaskView;
  const { entries } = (await callAction("tasks.timeline", { id: view.id })) as { entries: TimelineEntry[] };
  const text = taskDetail(view, entries);
  await ctx.ui.custom<void>(
    (tui, theme, _keybindings, done) => {
      const body = new Markdown(text, 1, 0, getMarkdownTheme());
      let top = 0;
      let last = 0;
      const page = () => Math.max(4, Math.floor(tui.terminal.rows * HEIGHT) - 2);
      const scroll = (lines: number) => {
        top = Math.max(0, Math.min(last, top + lines));
        tui.requestRender();
      };
      return {
        render(width: number) {
          const lines = body.render(width);
          last = Math.max(0, lines.length - page());
          top = Math.min(top, last);
          const shown = lines.slice(top, top + page());
          const place = `${top + 1}-${top + shown.length}/${lines.length}`;
          // Every line as wide as the window: nothing of what lies under it shows through.
          const full = (line: string) => line + " ".repeat(Math.max(0, width - visibleWidth(line)));
          return [theme.fg("accent", "─".repeat(width)), ...shown, theme.fg("dim", truncateToWidth(` ↑↓ PgUp PgDn · Esc closes · ${place}`, width))].map((line) => full(truncateToWidth(line, width)));
        },
        handleInput(data: string) {
          if (matchesKey(data, "escape") || data === "q") done();
          else if (matchesKey(data, "up")) scroll(-1);
          else if (matchesKey(data, "down")) scroll(1);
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
