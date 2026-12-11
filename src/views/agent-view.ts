/**
 * The agent's text beside the cards (`cards.ts`): what holds for every text an agent reads, and its errors. Pure: no
 * I/O. The full view (JSON, `callAction`'s answer) is for programs. The action list is `agentActions` (`actions/action.ts`).
 *
 * - `scrub`: never a path, a home or a full uuid in an agent's text. A home directory becomes `~`, any other absolute
 *   path `<path>` (`withoutPaths`, also the rule of a wave's stage details), a uuid its short id
 * - `agentError`: an error as one line with the way out (`factoryToolError`: a thrown one)
 */
import { errorText, FactoryError, withoutPaths } from "../base/util.ts";

const UUID = /\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const HOME = /\/(?:home|Users)\/[^/\s"'`]+/g;

/**
 * A home directory as `~`, any other absolute path as `<path>`, a uuid (task, wave, session) as its short id. With
 * `keepPaths` (the `repos.*` answers, whose repository paths are the handles an agent passes back) only the home goes.
 */
export function scrub(text: string, keepPaths = false): string {
  const homeless = text.replace(HOME, "~");
  return (keepPaths ? homeless : withoutPaths(homeless)).replace(UUID, "$1");
}

// ---- errors ----

function wayOut(error: { code: string; message: string; detail?: { force?: boolean } }): string {
  const message = error.message.toLowerCase();
  switch (error.code) {
    case "invalid":
      return "fix the params (factory actions {name} lists them)";
    case "not_found":
      if (/registered|git repository|repositor/.test(message)) return "repos.list";
      if (/branch/.test(message)) return "branches.list";
      if (/model/.test(message)) return "models.get";
      if (/wave/.test(message)) return "waves.list";
      return "tasks.list";
    case "busy":
      return "try again once it rests (tasks.wait)";
    case "refused":
      if (error.detail?.force === true) return "the same call with force: true drops it";
      return /\bwave\b/.test(message) ? "waves.get shows the actions valid now" : "tasks.get shows the actions valid now";
    default:
      return "tell the user: the factory failed";
  }
}

/** An error as one line: `code: message · next: the way out`. */
export function agentError(error: { code: string; message: string; detail?: { force?: boolean } }): string {
  return scrub(`${error.code}: ${error.message.replace(/\s*\n\s*/g, " ")} · next: ${wayOut(error)}`);
}

/** A failed tool call as the agent's one line; an error that is not a `FactoryError` is `failed`. */
export function factoryToolError(error: unknown): string {
  if (error instanceof FactoryError) return agentError({ code: error.code, message: error.message, detail: error.detail });
  return agentError({ code: "failed", message: errorText(error) });
}
