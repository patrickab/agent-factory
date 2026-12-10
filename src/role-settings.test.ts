import { expect, test } from "bun:test";
import { AGENT_ROLES, visibleTools } from "./role-settings.ts";
import { LENS_READING_TOOLS } from "./context-launcher.ts";

const TODAYS_TOOLS: Record<string, string[]> = {
  reviewer: ["read", "grep", "find", "ls", "bash", "read_diff", "scout", "feedback", "notify_supervisor", "submit_verdict", "preview_claim", "preview_release", "agent_browser"],
  "task-reviewer": ["read", "grep", "find", "ls", "bash", "read_diff", "submit_verdict"],
  scout: ["read", "grep", "find", "ls", "bash", "git", "map_read", "map_write"],
  orchestrator: ["read", "grep", "find", "ls", "bash", "scout", "feedback", "contract_write", "map_read", "map_write", "add_task", "change_task", "retry_task", "message_task", "ask_supervisor", "orchestration_done"],
  architect: ["read", "grep", "find", "ls", "bash", "map_read", "contract_write", "architect_done"],
};
const EDITING_ROLES = ["coder", "documenter"];
const EDITING_FACTORY_TOOLS = ["factory", "feedback", "map_read", "map_write", "factory_ask_supervisor", "factory_note", "preview_claim", "preview_release"];
const PREVIEW_TOOLS = ["preview_claim", "preview_release", "agent_browser"];
const OTHER_ROLES_FACTORY_TOOLS = ["submit_verdict", "orchestration_done", "git", "read_diff", "contract_write"];
const PI_TOOLS = ["read", "grep", "find", "ls", "bash", "edit", "write", "hashline_edit", "codemode", "tool_search", "lens_diagnostics", "agent_browser", ...LENS_READING_TOOLS];
const NEVER_FOR_READERS = ["edit", "write", "hashline_edit", "codemode", "tool_search", "lens_diagnostics", "pi_lens_activate_tools", "agent_browser_web_search"];
const LOADED = [...new Set([...Object.values(TODAYS_TOOLS).flat(), ...EDITING_FACTORY_TOOLS, ...PI_TOOLS, "pi_lens_activate_tools", "agent_browser_web_search", "user_tool"])];

test.each([...AGENT_ROLES])("visibleTools(%s)", (role) => {
  const visible = visibleTools(role, LOADED);
  if (EDITING_ROLES.includes(role)) {
    expect(new Set(visible)).toEqual(new Set([...EDITING_FACTORY_TOOLS, ...PI_TOOLS, "user_tool"]));
    expect(visible.filter((name) => OTHER_ROLES_FACTORY_TOOLS.includes(name))).toEqual([]);
    return;
  }
  expect(visible).toEqual(expect.arrayContaining([...TODAYS_TOOLS[role]!, ...LENS_READING_TOOLS]));
  expect(visible.filter((name) => NEVER_FOR_READERS.includes(name) || name === "user_tool")).toEqual([]);
  expect(visible).not.toContain("brainstorm");
  if (role !== "reviewer") expect(visible.filter((name) => PREVIEW_TOOLS.includes(name))).toEqual([]);
});
