/**
 * The help action: one action's full text, or every action one line each, rendered by `agentActions` (`agent-view.ts`).
 * ACTIONS and FEATURES are read only inside the handler: `features.ts` imports this module and `core.ts` imports `features.ts`.
 */
import { agentActions } from "./agent-view.ts";
import { card } from "./cards.ts";
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import type { Params } from "./core-shared.ts";
import { FactoryError } from "./util.ts";

async function help(params: Params): Promise<{ text: string }> {
  const { ACTIONS } = await import("./core.ts");
  const about = params.about as string | undefined;
  if (about !== undefined) {
    if (!Object.hasOwn(ACTIONS, about)) throw new FactoryError("not_found", `no action ${about}`);
    return { text: agentActions(ACTIONS, about) };
  }
  return {
    text: `actions:\n${agentActions(ACTIONS)}\nhelp {about: "<action>"} answers one action in full; run one the factory tool does not offer in a shell: factory <action> '<json params>'`,
  };
}

export const HELP = feature({
  name: "help",
  actions: {
    help: spec(
      {
        summary: "An action's full text: its fields, what it answers and when it is refused",
        help: [
          "- `about`: the name of any action, offered to you or not",
          "- With `about`: answers that action's text: its summary, every param (type, bounds, description, nested fields) and its help",
          "- Without `about`: answers every action one line each, and how to run one the factory tool does not offer: `factory <action> '<json params>'` in a shell",
          "- Refused (not_found) for an unknown action name",
        ].join("\n"),
      },
      { about: { type: "string", description: "The action to explain. Default: list every action" } },
      [],
      false,
      (params, result: { text: string }) => card("action", "quiet", params.about === undefined ? "help" : `help of ${String(params.about)}`, { text: result.text }),
    ),
  },
  get handlers(): Handlers {
    return { help };
  },
  toolBlurb: '"help" answers an action\'s full text, fields and answer; without `about` it lists every action; one the tool does not offer runs in a shell as `factory <action> \'<json params>\'`.',
});
