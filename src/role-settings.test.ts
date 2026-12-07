import { expect, test } from "bun:test";
import { AGENT_ROLES, visibleTools } from "./role-settings.ts";
import { LENS_READING_TOOLS } from "./context-launcher.ts";

const TODAYS_TOOLS: Record<string, string[]> = {
  reviewer: ["read", "grep", "find", "ls", "bash", "read_diff", "scout", "feedback", "notify_supervisor", "start_fix", "submit_verdict"],
  "task-reviewer": ["read", "grep", "find", "ls", "bash", "read_diff", "submit_verdict"],
  scout: ["read", "grep", "find", "ls", "git", "map_read", "map_write", "map_retire"],
  orchestrator: ["read", "grep", "find", "ls", "bash", "scout", "feedback", "contract_write", "map_read", "map_write", "map_retire", "add_task", "change_task", "retry_task", "message_task", "order_wave", "ask_supervisor", "orchestration_done"],
  planner: ["read", "grep", "find", "ls", "scout", "map_read", "map_move", "map_retire", "plan_done"],
  architect: ["read", "grep", "find", "ls", "map_read", "contract_write", "architect_done"],
};
const EDITING_ROLES = ["coder", "documenter", "fast-coder", "fast-documenter"];
const EDITING_FACTORY_TOOLS = ["factory", "feedback", "map_read", "map_write", "factory_ask_supervisor", "factory_note"];
const OTHER_ROLES_FACTORY_TOOLS = ["submit_verdict", "orchestration_done", "git", "plan_done", "read_diff", "contract_write"];
const PI_TOOLS = ["read", "grep", "find", "ls", "bash", "edit", "write", "hashline_edit", "codemode", "tool_search", "lens_diagnostics", ...LENS_READING_TOOLS];
const NEVER_FOR_READERS = ["edit", "write", "hashline_edit", "codemode", "tool_search", "lens_diagnostics", "pi_lens_activate_tools"];
const LOADED = [...new Set([...Object.values(TODAYS_TOOLS).flat(), ...EDITING_FACTORY_TOOLS, ...PI_TOOLS, "pi_lens_activate_tools", "user_tool"])];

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
});
