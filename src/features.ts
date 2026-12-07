/**
 * The features (`feature.ts`), one line each: the core ones first (settings, tasks, wait, waves), then the others
 * sorted. Their order is the order of the action list, of the `factory` tool's description and of the notices.
 */
import { SETTINGS } from "./feature-settings.ts";
import { TASKS } from "./feature-tasks.ts";
import { WAIT } from "./feature-wait.ts";
import { WAVES } from "./feature-waves.ts";
import { ORCHESTRATOR } from "./feature-orchestrator.ts";
import { ALERTS } from "./feature-alerts.ts";
import { BRAINSTORM } from "./feature-brainstorm.ts";
import { CONTEXT } from "./feature-context.ts";
import { CONTRACTS } from "./feature-contracts.ts";
import { DECISIONS } from "./feature-decisions.ts";
import { GATES } from "./feature-gates.ts";
import { HELP } from "./feature-help.ts";
import { PLAN } from "./feature-plan.ts";
import { PLANNER } from "./feature-planner.ts";
import { PLANS } from "./feature-plans.ts";
import { POINTS } from "./feature-points.ts";
import { REPORT } from "./feature-report.ts";
import { RENDER } from "./feature-render.ts";
import { SCOUTS } from "./feature-scouts.ts";

export const FEATURES = [
  SETTINGS,
  TASKS,
  WAIT,
  WAVES,
  ORCHESTRATOR,
  ALERTS,
  BRAINSTORM,
  CONTEXT,
  CONTRACTS,
  DECISIONS,
  GATES,
  HELP,
  PLAN,
  PLANNER,
  PLANS,
  POINTS,
  REPORT,
  RENDER,
  SCOUTS,
] as const;
