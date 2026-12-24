import {actions} from '../config/loader';
import {asksForAction, changesSomething} from './actionIntent';

/** The configured online action that the message asks for, or null. */
export function getOnlineActionType(query: string): string | null {
  const match = actions.find(
    action =>
      action.requiresOnline &&
      action.keywords.some(keyword => asksForAction(query, keyword, changesSomething(action))),
  );
  return match?.id ?? null;
}

export function requiresOnline(query: string): boolean {
  return getOnlineActionType(query) !== null;
}
