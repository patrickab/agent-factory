/** The insights namespace: `insights`, the waves' tables aggregated (`stats/insights.ts`, contracts insights-answer and insights-sections); its card is `insightsCard`. */
import { opt } from "@earendil-works/pi-schema";
import { action, namespace, WAVE_ID } from "./action.ts";
import { insights } from "../stats/insights.ts";
import { insightsCard } from "../views/cards.ts";

export const INSIGHTS = namespace({
  name: "insights",
  actions: {
    insights: action({
      summary: "Show the waves' figures aggregated: totals, per role, per task, outliers, context cost, runtime breakdown, tool input, orchestration overhead, parallelism, failed calls, waiting, provider errors and, over all waves, the trend per landed plan and the specifications' inputs against their outcome",
      help: "- Without wave: every ended wave with a kept table; with wave: that wave, a live one computed now, with its agents' lanes\n- Text: the totals, one line per role (agents, cost, median wall time, output tokens, turns, failed calls), per role and metric, the count of outliers (wall time or output above Q3 + 1.5 × IQR of their role) and the 3 largest, and, over all waves, one line per landed plan; then context per role, runtime parts with gates and slowest steps, tool input per role, orchestration overhead, parallelism, failed tool calls, waiting per role, provider errors and, over all waves, each specification's inputs against its outcome\n- Run-facts figures are null or unknown for a wave that predates the run facts (`facts.uncovered`)\n- An orchestrator's call reads its own wave whatever it passes\n- Answers the Insights `{version, scope, at, waves, estimated, totals, tasks, roles, taskBox, lanes, trend, facts, context, runtime, toolInput, overhead, parallelism, failures, waiting, errors, specifications}`; costs in dollars and times in ms, unrounded, null when unknown\n- Refused (not_found): no wave matches wave",
      params: { wave: opt(WAVE_ID) },
      mutates: false,
      run: (params) => insights(params.wave),
      view: (result) => insightsCard(result),
    }),
  },
});
