/** The map namespace: `map.agentView`, what an agent of a role sees of a repository's map (`agentMapView`), part by part with token estimates. */
import { oneOf, opt } from "@earendil-works/pi-schema";
import { action, namespace, REPO, repoPath } from "./action.ts";
import { agentMapView } from "../agents/context-map.ts";
import { MAP_VIEW_ROLES } from "../answers.ts";
import { card } from "../base/card.ts";
import { plural } from "../base/util.ts";

export const MAP = namespace({
  name: "map",
  actions: {
    "map.agentView": action({
      summary: "What an agent of a role sees of a repository's map: its parts with token estimates",
      help: [
        "- `role`: orchestrator (default; also the architect) or coder (also documenter, reviewer, scout)",
        "- Parts `{name, path, kind, chars, tokens, text}`, rendered as the launch context renders them; tokens are characters / 4",
        "  - kind always: in every launch; the orchestrator's index with files, the coder's index of directories and writer instructions",
        "  - kind on-demand: one per directory (`path`, \"\" the root): its full view for the orchestrator (the goal names it), its description view for the coder (the task's directory)",
        "- Answers `{repo, role, parts, alwaysTokens, onDemandTokens, totalTokens, note?}`; a map that cannot be read answers no parts and a `note`",
      ].join("\n"),
      params: { repo: REPO, role: opt(oneOf(MAP_VIEW_ROLES, { description: "Whose view: orchestrator (default) or coder" })) },
      mutates: false,
      run: async (params, { cwd }) => agentMapView(repoPath(params.repo, cwd), params.role ?? "orchestrator"),
      view: (result) =>
        card("action", "quiet", `${result.role}'s map of ${result.repo}: ~${result.alwaysTokens} tokens always, ~${result.onDemandTokens} on demand`, {
          rows: result.parts.map((part) => ({ label: part.kind, text: `${part.name}  ~${part.tokens} tokens` })),
          text: result.note ?? `${plural(result.parts.length, "part")}, ~${result.totalTokens} tokens in all`,
        }),
    }),
  },
});
