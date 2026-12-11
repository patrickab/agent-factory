/**
 * The notices namespace: the notifier's look in the core (contract plugin-calls). `notices.pending` claims what is due
 * to a session and answers it with what the plugin draws and watches (`lookNotices`, `notify/notice-look.ts`);
 * `notices.claim` claims a waited scout's report.
 * - The plugin sends what it is answered and keeps no notice of its own; it retries claimed interrupted work through its
 *   own `factoryCall` and looks again, so the retried work is read afresh
 * - What only the plugin process knows comes in as params and goes back in the answer
 * - Neither action has a view: no role's `factory` tool offers them
 * - Built by `noticesNamespace`: the namespaces' notices come in from `namespaces.ts`, which imports this module
 */
import { action, namespace } from "./action.ts";
import { claimNotices } from "../notify/notified.ts";
import { scoutNoticeKey, type NamespaceNotices } from "../notify/notify.ts";
import { lookNotices, type SeenSettings } from "../notify/notice-look.ts";

const IDS = { type: "array", items: { type: "string" } } as const;

/** The namespace; `namespaceNotices` (`namespaces.ts`) turns the items a look read into every namespace's notices. */
export function noticesNamespace(namespaceNotices: NamespaceNotices) {
  return namespace({
    name: "notices",
    actions: {
      "notices.pending": action({
        summary: "Claim and answer the notices due to a Pi session: the notifier's look",
        help: [
          "- `origin`: the session; `repo`: its primary checkout, whose origin-less plan waves report to it",
          "- `lastTurnAt`: informing notices of older states come folded",
          "- `skip`: ids not read again (final tasks and waves, settled peers' tasks, reported and waited scouts); `settings`: each repository's settings as last answered",
          "- Answers `{retries, notices, tree, tasks, settled, scouts, watch, settings}`: every notice answered is claimed, so no other call answers it again",
        ].join("\n"),
        params: {
          origin: { type: "string", minLength: 1 },
          repo: { type: "string" },
          lastTurnAt: { type: "string" },
          skip: { type: "object", properties: { tasks: IDS, waves: IDS, peers: IDS, scouts: IDS } },
          settings: { type: "object" },
        },
        required: ["origin"],
        mutates: true,
        run: async (params) =>
          lookNotices(
            {
              origin: params.origin,
              repo: params.repo ?? null,
              lastTurnAt: params.lastTurnAt ?? null,
              skip: { tasks: new Set(params.skip?.tasks), waves: new Set(params.skip?.waves), peers: new Set(params.skip?.peers), scouts: new Set(params.skip?.scouts) },
              // The plugin hands back what the last answer held.
              settings: (params.settings ?? {}) as SeenSettings,
            },
            namespaceNotices,
          ),
      }),
      "notices.claim": action({
        summary: "Claim a waited scout's report notice for a session",
        help: "- Answers `{claimed}`: true only for the call that claimed the key; false when it was delivered already (as a factory report)",
        params: { origin: { type: "string", minLength: 1 }, scout: { type: "string", minLength: 1 } },
        required: ["origin", "scout"],
        mutates: true,
        run: async (params) => {
          const claimed = await claimNotices([{ key: scoutNoticeKey(params.scout) }]);
          return { claimed: claimed.length > 0 };
        },
      }),
    },
  });
}
