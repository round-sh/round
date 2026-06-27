import { investorsAddHandler, investorsUpdateHandler } from "./handlers/investors";
import { tasksAddHandler, tasksUpdateHandler, tasksDoneHandler, tasksCancelHandler } from "./handlers/tasks";
import { meetingCreateHandler, emailLogHandler } from "./handlers/comms";
import { contactsAddHandler, contactsUpdateHandler, contactsRemoveHandler } from "./handlers/contacts";
import { objectionsAddHandler } from "./handlers/objections";
import { engageTrackAuthorHandler } from "./handlers/engage";
import { outreachDraftHandler } from "./handlers/outreach";
import {
  roundTermsHandler,
  roundCheckStatusHandler,
  returnsAssumptionsHandler,
  growthAssumptionsHandler,
  spendAddHandler,
  spendUpdateHandler,
  spendRemoveHandler,
} from "./handlers/model";
import { filesPatchHandler } from "./handlers/files";
import type { ApplyContext, ProposalHandler } from "./types";

/**
 * The proposal-kind registry: every handler, keyed by its kind. This is the one
 * place that knows the full set of kinds — adding a kind is one new handler
 * registered here, never an edit to the queue, the view builder, or a dispatch
 * switch (Open/Closed).
 *
 * Handlers are heterogeneous in their payload type, so the map erases it to
 * `unknown`; `dispatch` re-validates each payload against the handler's schema
 * before apply, which is where the type is recovered safely.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyHandler = ProposalHandler<any>;

const ALL: AnyHandler[] = [
  investorsAddHandler,
  investorsUpdateHandler,
  tasksAddHandler,
  tasksUpdateHandler,
  tasksDoneHandler,
  tasksCancelHandler,
  meetingCreateHandler,
  emailLogHandler,
  contactsAddHandler,
  contactsUpdateHandler,
  contactsRemoveHandler,
  objectionsAddHandler,
  engageTrackAuthorHandler,
  outreachDraftHandler,
  roundTermsHandler,
  roundCheckStatusHandler,
  returnsAssumptionsHandler,
  growthAssumptionsHandler,
  spendAddHandler,
  spendUpdateHandler,
  spendRemoveHandler,
  filesPatchHandler,
];

export const registry: ReadonlyMap<string, AnyHandler> = new Map(ALL.map((h) => [h.kind, h]));

/** The handler for a kind, or undefined for an unknown kind. */
export function getHandler(kind: string): AnyHandler | undefined {
  return registry.get(kind);
}

/**
 * Validate a stored payload against its kind's schema and perform the mutation.
 * Throws on an unknown kind or an invalid payload (the apply-time safety gate).
 * Returns the handler's short result note.
 */
export function dispatch(kind: string, payload: unknown, ctx: ApplyContext = {}): string {
  const handler = registry.get(kind);
  if (!handler) throw new Error(`Unknown proposal kind: ${kind}`);
  const parsed = handler.schema.parse(payload);
  return handler.apply(parsed, ctx);
}
