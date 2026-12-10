/**
 * The namespace modules (`action.ts`), one line each: settings, tasks, waves first, then the others sorted. Their
 * order is the order of the action list, of the `factory` tool's description and of the notices.
 * - Only this module and tests import an `actions-*.ts` module
 */
import { ALERTS } from "./actions-alerts.ts";
import { BRAINSTORM } from "./actions-brainstorm.ts";
import { CONTEXTS } from "./actions-contexts.ts";
import { CONTRACTS } from "./actions-contracts.ts";
import { DECISIONS } from "./actions-decisions.ts";
import { GATES } from "./actions-gates.ts";
import { HELP } from "./actions-help.ts";
import { NOTICES } from "./actions-notices.ts";
import { PLANS } from "./actions-plans.ts";
import { PREVIEWS } from "./actions-previews.ts";
import { SCOUTS } from "./actions-scouts.ts";
import { SETTINGS } from "./actions-settings.ts";
import { TASKS } from "./actions-tasks.ts";
import { WAVES } from "./actions-waves.ts";

export const NAMESPACES = [
  SETTINGS,
  TASKS,
  WAVES,
  ALERTS,
  BRAINSTORM,
  CONTEXTS,
  CONTRACTS,
  DECISIONS,
  GATES,
  HELP,
  NOTICES,
  PLANS,
  PREVIEWS,
  SCOUTS,
] as const;
