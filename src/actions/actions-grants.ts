/**
 * The grants namespace: the CLI-only steps through which a thread outside the factory's process (a gigachad thread)
 * becomes the factory's supervisor: `grants.issue`, `grants.bind`, `grants.revoke` of an MCP grant of the tool server
 * (`agents/tool-server.ts`). No view, so no agent role is offered them; called as `factory <action> '<json>' --call`.
 */
import { arr, oneOf, opt, str } from "@earendil-works/pi-schema";
import { bindGrant, issueGrant, revokeGrant, revokeSession } from "../agents/tool-server.ts";
import { FactoryError } from "../base/util.ts";
import { action, namespace } from "./action.ts";

export const GRANTS = namespace({
  name: "grants",
  actions: {
    "grants.issue": action({
      summary: "Issue an unbound MCP grant of the factory's tool server for a supervisor thread",
      help: [
        "- Answers {grant, mcpServer: {name, url, headers}}: grant is the id grants.bind takes; the token answers 401 until bound",
        "- Starts the tool server when none listens; failed: no t3 engine is configured or reachable",
        "- invalid: a tool the supervisor's tool table lacks",
      ].join("\n"),
      params: {
        role: oneOf(["supervisor"], { description: "The role the grant's tools run as" }),
        tools: arr(str(), { description: "The tools the token may list and call" }),
      },
      mutates: true,
      run: (params) => issueGrant(params),
    }),
    "grants.bind": action({
      summary: "Bind an issued grant to an engine session, which becomes a supervisor thread",
      help: "- Once per grant; failed: an unknown, bound or revoked grant, or a session the engine does not know",
      params: {
        grant: str({ description: "The grant id grants.issue answered" }),
        session: str({ description: "The engine session id of the thread" }),
      },
      mutates: true,
      run: async ({ grant, session }) => {
        await bindGrant(grant, session);
        return {};
      },
    }),
    "grants.revoke": action({
      summary: "Drop an unbound grant, or every token bound to an engine session and its supervisor binding",
      help: "- Exactly one of grant and session; revoking what is gone is no error",
      params: {
        grant: opt(str({ description: "An issued, unbound grant id" })),
        session: opt(str({ description: "An engine session id whose tokens and supervisor binding go" })),
      },
      mutates: true,
      run: async ({ grant, session }) => {
        if (grant !== undefined && session === undefined) await revokeGrant(grant);
        else if (session !== undefined && grant === undefined) await revokeSession(session);
        else throw new FactoryError("invalid", "grants.revoke takes exactly one of grant and session");
        return {};
      },
    }),
  },
});
