/** The previews namespace: `previews.list`, the preview pool's slots for gigachad-bot to poll (`preview-slots.ts`, contract `preview-slots`). */
import { action, namespace } from "./action.ts";
import { listPreviewSlots } from "../pool/preview-slots.ts";

export const PREVIEWS = namespace({
  name: "previews",
  actions: {
    "previews.list": action({
      summary: "The preview slots and the queue length",
      help: [
        "- Read-only and cheap: no side effect on the pool, safe to poll",
        "- Answers `{slots: {slot, url, state, repo, commit, holder}[], queued}`, one slot per pool entry in slot order",
        "- `state`: starting, ready, failed or idle; `holder` is null while the slot is free",
      ].join("\n"),
      params: {},
      mutates: false,
      run: listPreviewSlots,
    }),
  },
});
