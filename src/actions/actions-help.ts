/**
 * The help namespace: one action's full text, or every action one line each, rendered by `agentActions` (`action.ts`).
 * - Gets the action table as a function (`namespaces.ts` builds it from the namespaces, this one among them), read at each run
 */
import { opt, str } from "@earendil-works/pi-schema";
import { action, agentActions, namespace, type ActionSpec } from "./action.ts";
import { card } from "../base/card.ts";
import { FactoryError } from "../base/util.ts";

/** The namespace; `actionTable` answers every action by name. */
export function helpNamespace(actionTable: () => Readonly<Record<string, ActionSpec>>) {
  return namespace({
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
        params: { about: opt(str({ description: "The action to explain. Default: list every action" })) },
        mutates: false,
        run: async ({ about }): Promise<{ text: string }> => {
          const actions = actionTable();
          if (about === undefined) {
            return {
              text: `actions:\n${agentActions(actions)}\nhelp {about: "<action>"} answers one action in full; run one the factory tool does not offer in a shell: factory <action> '<json params>'`,
            };
          }
          if (!Object.hasOwn(actions, about)) throw new FactoryError("not_found", `no action ${about}`);
          return { text: agentActions(actions, about) };
        },
        view: (result, params) => card("action", "quiet", params.about === undefined ? "help" : `help of ${params.about}`, { text: result.text }),
      }),
    },
    toolBlurb: '"help" answers an action\'s full text, fields and answer; without `about` it lists every action; one the tool does not offer runs in a shell as `factory <action> \'<json params>\'`.',
  });
}
