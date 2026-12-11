/** The decisions namespace: `decisions.list`, a session's decisions in order (`decisions.ts`, contract `cards`). */
import { opt, str } from "@earendil-works/pi-schema";
import { action, namespace } from "./action.ts";
import { card } from "../base/card.ts";
import { readDecisions } from "../notify/decisions.ts";
import { FactoryError, nonEmpty, plural, short } from "../base/util.ts";

/** A notice key (`notify.ts`: `<task|wave>:<id>:<event>:...`) as the agent reads it: `wave 3f2a91c0 rejected`. */
function answered(key: string): string {
  const [kind, id, event] = key.split(":");
  return event === undefined ? short(key) : `${kind} ${short(id)} ${event}`;
}

export const DECISIONS = namespace({
  name: "decisions",
  actions: {
    "decisions.list": action({
      summary: "The decisions of a session in order",
      help: [
        "- A decision: an action of the supervisor that settles a question, rejection or block",
        "- Answers `{decisions: {at, card}[]}`; `card.answers` is the notice key it settles, when it settles one",
        "- Refused (invalid) without `origin` outside a Pi session",
      ].join("\n"),
      params: { origin: opt(str({ description: "The session whose decisions to list. Default: the calling session" })) },
      mutates: false,
      run: async (params, { origin }) => {
        const session = nonEmpty(params.origin) ?? origin;
        if (session === undefined) throw new FactoryError("invalid", "decisions.list needs origin, the session's id, outside a Pi session");
        return { decisions: await readDecisions(session) };
      },
      view: (result) =>
        card("action", "quiet", result.decisions.length === 0 ? "no decisions" : plural(result.decisions.length, "decision"), {
          rows: result.decisions.map((entry, index) => ({ label: String(index + 1), text: `${entry.card.title}${entry.card.answers === undefined ? "" : `  answers ${answered(entry.card.answers)}`}` })),
        }),
    }),
  },
  toolBlurb: '"decisions.list" to recall what you settled before reporting.',
});
