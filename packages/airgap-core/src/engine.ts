// The app's own request code behind a small interface. scripts/build.mjs bundles
// this file, and native.mjs replaces the phone modules with the caller's options.

import {getDocumentById, replaceKnowledgeFromBundle} from '../../../src/knowledge';
import {
  setBackendConnector,
  type BackendConnector,
  type BackendRequestOptions,
} from '../../../src/services/backendConnector';
import {connectivityService} from '../../../src/services/connectivityService';
import {meaningSearch} from '../../../src/services/meaningSearch';
import {offlineQueue} from '../../../src/services/offlineQueue';
import {
  clearConversationHistory,
  processMessage,
  type OrchestratorResponse,
} from '../../../src/services/orchestrator';
import type {Airgap, AirgapOptions, AirgapRecord, Answer} from '../index';
import {toDocuments} from './options';

declare const __airgap: {options: AirgapOptions; tellConnection(): void};

const {options} = __airgap;
let sends = 0;

async function send(action: string, text: string, request?: BackendRequestOptions) {
  sends += 1;
  if (!options.send) throw new Error('Set the send option to run an action');
  const reply = await options.send({action, text, requestId: request?.idempotencyKey});
  return {message: String(reply ?? 'Done.')};
}

setBackendConnector({
  executeAction: (action, params, request) => send(action, String(params.query ?? ''), request),
} as BackendConnector);

function kindOf(response: OrchestratorResponse, sent: boolean): Answer['kind'] {
  const {audit, source} = response;
  if (audit?.responseReason === 'awaiting_confirmation') return 'confirm';
  if (source === 'queue') return 'queued';
  if (sent) return 'sent';
  if (source === 'refusal') return 'refused';
  if (audit?.kbDocIds.length) return 'record';
  return audit?.confidence === 0 ? 'none' : 'message';
}

function recordOf(id: string): AirgapRecord[] {
  const doc = getDocumentById(id);
  if (!doc) return [];
  const {title, content, keywords, metadata} = doc;
  const source = typeof metadata?.source === 'string' ? {source: metadata.source} : {};
  return [{id, title, content, keywords, ...source}];
}

async function ask(text: string): Promise<Answer> {
  __airgap.tellConnection();
  const before = sends;
  const response = await processMessage(text);
  return {
    kind: kindOf(response, sends > before),
    text: response.text,
    records: (response.audit?.kbDocIds ?? []).flatMap(recordOf),
    replies: (response.suggestedReplies ?? []).map(({value}) => value),
  };
}

const STATUS = {pending: 'waiting', processing: 'sending', failed: 'failed'} as const;

function outbox(): ReturnType<Airgap['outbox']> {
  return offlineQueue.getQueue().flatMap(({id, type, query, status}) =>
    status === 'completed'
      ? []
      : [
          {
            id,
            action: type,
            label: options.actions?.find(action => action.id === type)?.label ?? type,
            text: query,
            status: STATUS[status],
          },
        ],
  );
}

async function sendOutbox(): ReturnType<Airgap['sendOutbox']> {
  __airgap.tellConnection();
  if (!connectivityService.isOnline()) return [];
  const results = await offlineQueue.processQueue();
  return results
    .filter(({action}) => action.status === 'completed')
    .map(({action, response}) => ({id: action.id, action: action.type, reply: response}));
}

const airgap: Airgap = {
  ask,
  outbox,
  sendOutbox,
  retry(id) {
    if (outbox().some(item => item.id === id && item.status === 'failed')) offlineQueue.retry(id);
  },
  remove: id => offlineQueue.remove(id),
  setRecords(records) {
    replaceKnowledgeFromBundle(
      JSON.stringify({files: {'records.json': JSON.stringify(toDocuments(records))}}),
    );
    // A later "are you sure?" must not repeat a record that is gone.
    clearConversationHistory();
  },
  prepare: () => meaningSearch.prepare(),
  clear: clearConversationHistory,
};

export default airgap;
