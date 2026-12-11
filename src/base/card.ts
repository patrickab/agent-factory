/**
 * The card model: the one view model of every factory event (contract `cards`), its types and `card()`, which builds one.
 * The cards of each event and their text live in `views/cards.ts`; every area may import the model.
 * - `FactoryCard.cost` is in cents, every other cost in unrounded dollars. A card has no undefined field and no empty
 *   list: it survives a JSON round trip unchanged
 */
export type CardKind = "wave" | "task" | "scout" | "proof" | "contract" | "decision" | "action" | "brainstorm" | "plan";
export type CardTone = "attention" | "quiet";
export type CardRow = { label: string; text: string };
export type CardFinding = { severity: "blocker" | "major" | "minor"; file?: string; line?: number; text: string };
/** A commit: `sha` short (8 characters), `subject` its subject line. */
export type CardCommit = { sha: string; subject: string };
/** A wave's task; `commit` the one it landed, absent when it landed none. */
export type CardTask = { key: string; title: string; state: string; commit?: CardCommit };
/** One specification of a landed plan; `cost` in DOLLARS, unlike `FactoryCard.cost`. */
export type CardSpecification = {
  id: string;
  title: string;
  /** Dollars, unrounded (unlike `FactoryCard.cost`); absent while unknown. */
  cost?: number;
  /** The directory name of the repository it was built in. */
  repo?: string;
  /** The tasks of the merged waves serving it, wave order then task order. */
  tasks?: CardTask[];
  /** The one commit of each serving wave that landed more than one commit. */
  landed?: CardCommit[];
};
/** One section of a plan's summary; `items` is never empty. */
export type CardSection = { title: string; items: string[] };

/** Version 1 (contract `cards`). A renderer ignores fields it does not know. */
export interface FactoryCard {
  v: 1;
  kind: CardKind;
  tone: CardTone;
  /** One line, no `factory:` prefix. */
  title: string;
  /** The wave's tag, on every card of a wave or of its tasks. */
  tag?: string;
  /** The short id of the wave, task, scout or proof. */
  id?: string;
  state?: string;
  /** Cents (the v1 field readers depend on). */
  cost?: number;
  progress?: { done: number; total: number };
  rows?: CardRow[];
  findings?: CardFinding[];
  /** Markdown: the question, the message sent, a report, a brief. */
  text?: string;
  /** The notice key of the card this one answers (a decision). */
  answers?: string;
  /** A wave card: its own tasks only. */
  tasks?: CardTask[];
  /** Plan card: the landing commit on the target. */
  landing?: CardCommit & { target: string };
  /** Plan card: ms from the first wave's start to the last wave's end. */
  time?: number;
  /** Plan card: one per specification of the plan, in its order. */
  specifications?: CardSpecification[];
  /** Plan card: minor findings over all its waves. */
  minors?: { fixed: number; open: number };
  /** Plan card: the summary's non-empty sections, in order. */
  summary?: CardSection[];
}

type Draft = Omit<FactoryCard, "v" | "kind" | "tone" | "title"> & { kind?: CardKind; tone?: CardTone; title?: string };

/** `draft` without undefined, null or empty fields. */
function compact<T extends object>(draft: T): Partial<T> {
  return Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0))) as Partial<T>;
}

/** The card with no undefined field, no empty list and no empty text, inside its specifications too. */
export function card(kind: CardKind, tone: CardTone, title: string, draft: Draft = {}): FactoryCard {
  const { v: _v, kind: _kind, tone: _tone, title: _title, ...fields } = draft as Draft & { v?: 1 };
  const specifications = fields.specifications?.map((specification) => compact(specification) as CardSpecification);
  // SAFETY: compact keeps only Draft fields: with v, kind, tone and title a FactoryCard.
  return { v: 1, kind, tone, title, ...compact({ ...fields, specifications }) } as FactoryCard;
}
