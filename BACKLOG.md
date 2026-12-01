# Backlog

Ideas the owner wants, not yet planned. Move an item into a plan when it is taken up.

- **Own compaction**: a Pi extension that replaces Pi's compaction and writes the handover in the owner's format (state, decisions, next steps, open questions), so a compacted session continues from the handover. Decide the handover format first
- **Filters over logs**: queries over a log's state or its lines (e.g. decisions changed this week, open questions per plan), exposed to agents and views
- **Metrics from logs**: counts and costs computed from the logs (decisions per day, time from idea to merge, cost per specification)
- **Trace from idea to commit**: one view from an idea through its questions, decisions, specification, waves and commits
- **Record fields on pi-schema**: build the field layer of the record primitive (types, checks, JSON Schema of the bundled tool) on `@earendil-works/pi-schema` (Pi's dependency-free JSON Schema builders, validation, coercion of model arguments). Gain: tested base, coerced arguments instead of refusals. Take up when the field types are next touched or refused arguments show up
- **Automatic model fallback**: when a model's quota is exhausted or it stays unresponsive after the retries, continue the turn on a configured fallback model (e.g. the next tier's) instead of blocking, recorded as the launch's model
