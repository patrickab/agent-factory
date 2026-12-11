/**
 * The alerts namespace: `alerts.check`, a desktop notification for what has needed an answer for 20 and again for 60
 * minutes (`checkAlerts`, `notify/alerts.ts`), for when no Pi session's notifier acts on it.
 * - No factory process runs while work waits for an answer (a resting runner exits): a systemd user timer
 *   (`systemd/factory-alerts.*`) runs this action every 5 minutes
 */
import { action, namespace } from "./action.ts";
import { checkAlerts } from "../notify/alerts.ts";

export const ALERTS = namespace({
  name: "alerts",
  actions: {
    "alerts.check": action({
      summary: "Send desktop notifications for notices left unanswered",
      help: [
        "- Run by a systemd user timer every 5 minutes; not offered in the factory tool",
        "- Alerts each notice that has needed an answer for 20, and again for 60 minutes, with notify-send",
        "- Off with `desktop: false` in `<factory home>/alerts.yaml`; nothing is sent without notify-send or a display session",
        "- Answers `{alerted: string[]}`: the notice keys alerted",
        "- Fails when a notification fails to send; those are retried by the next check",
      ].join("\n"),
      params: {},
      mutates: false,
      run: checkAlerts,
    }),
  },
});
