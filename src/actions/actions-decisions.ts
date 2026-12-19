/**
 * The decisions namespace: `decisions.list`, a session's decisions in order, and `decisions.record`, a decision the
 * supervisor took on the owner's behalf (`decisions.ts`, contracts `cards` and `decision-record`).
 * - `decisions.record` declares no `decides`: it settles no notice, so the factory tool does not log it a second time
 * - The blurb carries the escalation rule; only the supervisor's tool text shows it (its role offers these actions)
 */
import { opt, str } from "@earendil-works/pi-schema";
import { action, namespace, type ActionContext } from "./action.ts";
import { card } from "../base/card.ts";
import { appendDecision, readDecisions, type OnBehalf } from "../notify/decisions.ts";
import { FactoryError, nonEmpty, plural, short } from "../base/util.ts";

/** A notice key (`notify.ts`: `<task|wave>:<id>:<event>:...`) as the agent reads it: `wave 3f2a91c0 rejected`. */
function answered(key: string): string {
  const [kind, id, event] = key.split(":");
  return event === undefined ? short(key) : `${kind} ${short(id)} ${event}`;
}

/** The session a call is about: `origin` given, else the calling one. */
function sessionOf(action: string, given: string | undefined, { origin }: ActionContext): string {
  const session = nonEmpty(given) ?? origin;
  if (session === undefined) throw new FactoryError("invalid", `${action} needs origin, the session's id, outside a Pi session`);
  return session;
}

/** A required one-line param. */
function requiredLine(name: string, value: string): string {
  const line = nonEmpty(value)?.trim();
  if (line === undefined || line.includes("\n")) throw new FactoryError("invalid", `${name} must be one non-empty line`);
  return line;
}

/** The card of a decision on the owner's behalf, in the log and as the tool's answer. */
const onBehalfCard = (onBehalf: OnBehalf) => card("decision", "quiet", onBehalf.what, { text: `rather than: ${onBehalf.alternative}` });

export const DECISIONS = namespace({
  name: "decisions",
  actions: {
    "decisions.list": action({
      summary: "The decisions of a session in order",
      help: [
        "- A decision: an action of the supervisor that settles a question, rejection or block, or one recorded with decisions.record",
        "- Answers `{decisions: {at, card, onBehalf?}[]}`; `card.answers` is the notice key it settles, when it settles one; `onBehalf` {what, alternative, about?} on a recorded one",
        "- Refused (invalid) without `origin` outside a Pi session",
      ].join("\n"),
      params: { origin: opt(str({ description: "The session whose decisions to list. Default: the calling session" })) },
      mutates: false,
      run: async (params, context) => ({ decisions: await readDecisions(sessionOf("decisions.list", params.origin, context)) }),
      view: (result) =>
        card("action", "quiet", result.decisions.length === 0 ? "no decisions" : plural(result.decisions.length, "decision"), {
          rows: result.decisions.map((entry, index) => ({ label: String(index + 1), text: `${entry.card.title}${entry.card.answers === undefined ? "" : `  answers ${answered(entry.card.answers)}`}` })),
        }),
    }),
    "decisions.record": action({
      summary: "Record a decision you took on the owner's behalf",
      help: [
        "- Appends it to the calling session's decisions, which the owner reads as decided for them and may overrule",
        "- `about`: the wave, task or brainstorm record id it belongs to, so an overrule reaches it",
        "- Refused (invalid) for an empty or multi-line `what` or `alternative`, and outside a Pi session",
      ].join("\n"),
      params: {
        what: str({ description: "The decision taken, one line" }),
        alternative: str({ description: "The option rejected, one line" }),
        about: opt(str({ description: "The wave, task or brainstorm record id the decision belongs to" })),
      },
      mutates: true,
      run: async (params, context) => {
        const session = sessionOf("decisions.record", undefined, context);
        const about = nonEmpty(params.about)?.trim();
        const onBehalf: OnBehalf = { what: requiredLine("what", params.what), alternative: requiredLine("alternative", params.alternative), ...(about === undefined ? {} : { about }) };
        await appendDecision(session, onBehalfCard(onBehalf), onBehalf);
        return { recorded: onBehalf };
      },
      view: (result) => onBehalfCard(result.recorded),
    }),
  },
  toolBlurb: [
    '"decisions.list" to recall what you settled before reporting.',
    "Answer every orchestrator or coder ask you can derive from the owner's recorded decisions and specifications, and record each answer with \"decisions.record\". Only an escalation-worthy ask goes to the owner, and you ask it yourself through gigachad's ask_decision tool (with the ask's structured fields); orchestrators and coders never ask the owner. Escalation-worthy: (1) the owner would notice it in the outcome, (2) it is hard to undo (data, long-lived architecture, deletion, cost far over estimate), (3) the owner's recorded decisions do not cover it or contradict each other, (4) it touches security or secrets.",
  ].join(" "),
});
