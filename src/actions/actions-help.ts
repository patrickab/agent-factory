/**
 * The help namespace: one action's full text, or every action one line each, rendered by `agentActions` (`agent-view.ts`).
 * - Imports `core.ts` only inside its run: `core.ts` builds `ACTIONS` on load from the namespaces, this one among them
 */
import { action, namespace } from "./action.ts";
import { agentActions } from "../views/agent-view.ts";
import { card } from "../views/cards.ts";
import { FactoryError } from "../base/util.ts";

export const HELP = namespace({
  name: "help",
  actions: {
    help: action({
      summary: "An action's full text: its fields, what it answers and when it is refused",
      help: [
        "- `about`: the name of any action, offered to you or not",
        "- With `about`: answers that action's text: its summary, every param (type, bounds, description, nested fields) and its help",
        "- Without `about`: answers every action one line each, and how to run one the factory tool does not offer: `factory <action> '<json params>'` in a shell",
        "- Refused (not_found) for an unknown action name",
      ].join("\n"),
      params: { about: { type: "string", description: "The action to explain. Default: list every action" } },
      mutates: false,
      run: async ({ about }): Promise<{ text: string }> => {
        const { ACTIONS } = await import("../core.ts");
        if (about === undefined) {
          return {
            text: `actions:\n${agentActions(ACTIONS)}\nhelp {about: "<action>"} answers one action in full; run one the factory tool does not offer in a shell: factory <action> '<json params>'`,
          };
        }
        if (!Object.hasOwn(ACTIONS, about)) throw new FactoryError("not_found", `no action ${about}`);
        return { text: agentActions(ACTIONS, about) };
      },
      view: (result, params) => card("action", "quiet", params.about === undefined ? "help" : `help of ${params.about}`, { text: result.text }),
    }),
  },
  toolBlurb: '"help" answers an action\'s full text, fields and answer; without `about` it lists every action; one the tool does not offer runs in a shell as `factory <action> \'<json params>\'`.',
});
