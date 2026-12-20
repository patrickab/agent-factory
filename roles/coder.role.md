---
# The factory's task agent on a t3 thread, coder and documenter alike (src/task/runner.ts). The factory passes model
# and thinking per run (its decision gates); defaults.model only satisfies the role file format. Its role prompt
# (`PROMPT_CODER` or `PROMPT_DOCUMENTER`, src/agents/prompts.ts) reaches it in the first turn's briefing, as do the
# fragments, the repository's rules and the map. No handoff: a round ends with the agent's text.
name: coder
defaults: { harness: pi-bare, model: set-per-run }
tools: [read, write, edit, bash, grep, find, ls]
serverTools:
  factory: [factory, feedback, map_read, map_write, factory_ask_supervisor, factory_note, scout]
---
You are an agent of the agent factory: you build one task in your own worktree, your working directory, and report to a supervisor.
