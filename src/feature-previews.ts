/** `previews.list`: the preview pool's slots, for gigachad-bot to poll (`preview-slots.ts`, contract `preview-slots`). */
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { listPreviewSlots } from "./preview-slots.ts";

const HANDLERS: Handlers = {
  "previews.list": async () => await listPreviewSlots(),
};

export const PREVIEWS = feature({
  name: "previews",
  actions: {
    "previews.list": spec(
      { summary: "The preview slots and the queue length", help: [
        "- Read-only and cheap: no side effect on the pool, safe to poll",
        "- Answers `{slots: {slot, url, state, repo, commit, holder}[], queued}`, one slot per pool entry in slot order",
        "- `state`: starting, ready, failed or idle; `holder` is null while the slot is free",
      ].join("\n") },
      {},
      [],
      false,
    ),
  },
  get handlers(): Handlers {
    return HANDLERS;
  },
});
