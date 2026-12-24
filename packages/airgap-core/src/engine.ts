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
import {
  offlineQueue,
  unfinishedRequestReply,
  unsureRequestReply,
} from '../../../src/services/offlineQueue';
import {
  clearConversationHistory,
  dropLateAnswer,
  processMessage,
  type OrchestratorResponse,
} from '../../../src/services/orchestrator';
import type {Airgap, AirgapOptions, AirgapRecord, Answer} from '../index';
import {OWN, toDocuments} from './options';

declare const __airgap: {options: AirgapOptions; tellConnection(): void};

const {options} = __airgap;
const {actions = [], sendTimeoutMs = 15_000} = options;
const callerId = (type: string) => type.slice(OWN.length);
// What the backend said to a question. Its replies to the outbox do not go in here.
const replies: string[] = [];
let timesForgotten = 0;

// The outbox waits for each request, so a send without an end would block the next one.
async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error('The backend did not answer'), {name: 'TimeoutError'})),
      sendTimeoutMs,
    );
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function send(type: string, text: string, request?: BackendRequestOptions) {
  if (!options.send) throw new Error('Set the send option to run an action');
  const requestId = request?.idempotencyKey;
  try {
    // The app counts a reply without a text as a failure.
    const message = await inTime(options.send({action: callerId(type), text, requestId}));
    if (!requestId && typeof message === 'string') replies.push(message);
    return {message};
  } finally {
    // The connection can drop between two requests of the outbox.
    __airgap.tellConnection();
  }
}

setBackendConnector({
  executeAction: (type, params, request) => send(type, String(params.query ?? ''), request),
} as BackendConnector);

function kindOf({audit, source, text}: OrchestratorResponse): Answer['kind'] {
  if (audit?.responseReason === 'awaiting_confirmation') return 'confirm';
  if (source === 'queue') return 'queued';
  if (source === 'refusal') return 'refused';
  if (audit?.kbDocIds.length) return 'record';
  // The app can put "I did not send your earlier request" before the reply.
  const says = (reply: string) => text === reply || text.endsWith(`\n\n${reply}`);
  const place = replies.findIndex(says);
  if (place >= 0) {
    replies.splice(place, 1);
    return 'sent';
  }
  if (says(unfinishedRequestReply()) || says(unsureRequestReply())) return 'failed';
  return audit?.confidence === 0 ? 'none' : 'message';
}

/** The app writes titles and labels as **bold**, and a plain text field would show the stars. */
function plainText(text: string, kind: Answer['kind'], records: AirgapRecord[]): string {
  let plain = text;
  for (const {title, content} of records) {
    plain = plain.replace(`**${title}**\n${content}`, () => `${title}\n${content}`);
  }
  if (kind !== 'confirm' && kind !== 'queued') return plain;
  return actions.reduce((all, {label}) => all.replace(`**${label}**`, () => label), plain);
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
  const before = timesForgotten;
  const response = await processMessage(text);
  // An answer that was on its way must not bring the conversation back.
  if (timesForgotten !== before) dropLateAnswer(text, response.text);
  const records = (response.audit?.kbDocIds ?? []).flatMap(recordOf);
  const kind = kindOf(response);
  return {
    kind,
    text: plainText(response.text, kind, records),
    records,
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
            action: callerId(type),
            label: actions.find(action => action.id === callerId(type))?.label ?? callerId(type),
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
  // The backend has these now, so the person's words do not stay in the storage.
  for (const {id, status} of offlineQueue.getQueue()) {
    if (status === 'completed') offlineQueue.remove(id);
  }
  return results
    .filter(({action}) => action.status === 'completed')
    .map(({action, response}) => ({
      id: action.id,
      action: callerId(action.type),
      reply: response,
    }));
}

function clear() {
  timesForgotten += 1;
  clearConversationHistory();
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
  },
  prepare: () => meaningSearch.prepare(),
  clear,
  forget() {
    clear();
    offlineQueue.clear();
  },
};

export default airgap;
