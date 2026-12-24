/**
 * Tool calling: a deterministic keyword router.
 *
 * No model chooses, authorizes or words backend work. Airgap matches the
 * configured keywords, runs the known backend method, and shows the summary
 * that the backend result gives. A tool that changes something runs only after
 * the person confirms it, and it waits in the outbox while the device is offline.
 *
 * See docs/tool-calling.md for the full boundary.
 */

import {config} from '../config/loader';
import {logger} from './logger';
import {connectivityService} from './connectivityService';
import {failedRequestReply, offlineQueue, runBackendAction} from './offlineQueue';
import {isGovernmentDomain} from './actionQueueTypes';
import {asksForAction, changesSomething} from '../utils/actionIntent';
import {showsOutbox} from '../utils/appChrome';

export interface ToolDefinition {
  /** Unique identifier. Matches the backend method name by convention. */
  name: string;
  /** Human-readable description shown in docs and the dev panel. */
  description: string;
  /** Keyword list. Any match (case-insensitive, whole-word) selects this tool. */
  keywords: string[];
  /** Can this tool be safely queued when offline? */
  offlineQueueEligible?: boolean;
  /** False for a tool that only reads. A tool without the flag waits for a yes. */
  stateChanging?: boolean;
  /** Which vertical owns this tool (telco/banking/healthcare/etc.). */
  vertical?: string;
  /** The backend method to invoke. Mapped by name. */
  backendMethod?: string;
}

export interface ToolResult {
  toolName: string;
  ok: boolean;
  /** Structured output used for LLM grounding. */
  data?: Record<string, unknown>;
  /**
   * Pre-formatted human-readable summary. The LLM is asked to paraphrase
   * this rather than regenerate it from scratch, which keeps numbers exact.
   */
  summary?: string;
  /** Populated when the tool was queued instead of executed. */
  queuedActionId?: string;
  error?: string;
}

function getTools(): ToolDefinition[] {
  if (isGovernmentDomain()) return [];
  return (config as unknown as {tools?: ToolDefinition[]}).tools ?? [];
}

/** The first configured tool that the message asks for, or null. */
export function findToolForQuery(query: string): ToolDefinition | null {
  const match = getTools().find(tool =>
    tool.keywords.some(keyword => asksForAction(query, keyword, changesSomething(tool))),
  );
  return match ?? null;
}

export const NEEDS_CONNECTION_REPLY =
  'This action requires an internet connection. Please try again when you are back online.';

/**
 * Execute a tool against the currently-registered backend connector.
 * If the tool is state-changing and the device is offline, queue the action
 * instead and return a queuedActionId.
 */
export async function executeTool(tool: ToolDefinition, query: string): Promise<ToolResult> {
  if (isGovernmentDomain()) {
    return {
      toolName: tool.name,
      ok: false,
      error: 'no_agency_integration',
      summary: 'Unavailable: no agency integration exists. No request was sent or queued.',
    };
  }
  const online = connectivityService.isOnline();
  const isChange = changesSomething(tool);
  // The config schema makes a tool queue eligible unless it opts out.
  const queueEligible =
    tool.offlineQueueEligible !== false && (!isChange || showsOutbox(config.features));

  if (!online && !queueEligible) {
    return {
      toolName: tool.name,
      ok: false,
      error: 'offline_not_eligible',
      summary: NEEDS_CONNECTION_REPLY,
    };
  }

  if (!online && isChange) {
    const action = offlineQueue.enqueue('tool_call', query, '', tool.name, tool.backendMethod);
    logger.info('tools', 'Queued offline tool call', {
      tool: tool.name,
      id: action.id,
    });
    return {toolName: tool.name, ok: true, queuedActionId: action.id};
  }

  try {
    const {data, summary} = await runBackendAction(tool.backendMethod ?? tool.name, query);
    logger.info('tools', 'Tool executed', {tool: tool.name, online});
    return {toolName: tool.name, ok: true, data, summary};
  } catch (err) {
    const message = err instanceof Error ? err.message : undefined;
    logger.error('tools', 'Tool execution failed', {
      tool: tool.name,
      error: message,
    });
    return {
      toolName: tool.name,
      ok: false,
      error: message ?? 'unknown_error',
      summary: failedRequestReply(err, isChange),
    };
  }
}

/**
 * Diagnostic view for the dev panel.
 */
export function listRegisteredTools(): ToolDefinition[] {
  return getTools();
}
