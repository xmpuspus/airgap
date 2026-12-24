import {v4 as uuidv4} from 'uuid';
import {config, brand, interpolate} from '../config/loader';
import {getBackendConnector, type BackendRequestOptions} from './backendConnector';
import {connectivityService} from './connectivityService';
import {logger} from './logger';
import {getSecureStore} from './secureStorage';
import {isGovernmentDomain, type QueueRecord} from './actionQueueTypes';

const queueStorage = () => getSecureStore('offline-queue');
const QUEUE_KEY = 'queued_actions';

// No template prompt covers a failed request, and no follow-up comes after
// this reply, so it must not promise one.
export function unfinishedRequestReply(): string {
  return interpolate(
    'I could not complete that request right now. Please try again later or call {{hotline}}.',
    config,
  );
}

// A gateway answered, but it lost the reply of the server.
const LOST_REPLY = 'LostReplyError';
// The other three are the errors of fetch() when no answer comes in time, or when the connection
// drops. The server can still have the request. In the outbox, the request ID lets it drop the repeat.
const NO_ANSWER = new Set(['TypeError', 'AbortError', 'TimeoutError', LOST_REPLY]);
// An app can throw something that is not an Error.
const nameOf = (error: unknown) => (error as Error | null)?.name ?? '';

export function unsureRequestReply(): string {
  return interpolate(
    'I got no answer, so I do not know if your request went through. Call {{hotline}} to check it before you ask again.',
    config,
  );
}

/** A second try of a change that is already with the service can do it twice. */
export function failedRequestReply(error: unknown, isChange: boolean): string {
  return isChange && NO_ANSWER.has(nameOf(error)) ? unsureRequestReply() : unfinishedRequestReply();
}

export function accountActionReply(): string {
  // hotlineLabel is optional, and an empty one would leave "()" in the text.
  const hotline = brand.hotlineLabel ? '{{hotline}} ({{hotlineLabel}})' : '{{hotline}}';
  return interpolate(
    'Account changes like cancellation, disconnection, or deactivation require verification. ' +
      `Please call ${hotline} or visit any {{brandName}} store with a valid ID to proceed.`,
    config,
  );
}

export interface BackendActionResult {
  data: Record<string, unknown>;
  summary: string;
}

// The app shows these texts as proof, so a reply without one counts as a failure.
function withTexts<T extends object>(reply: T, ...fields: (keyof T & string)[]): T {
  const missing = fields.find(field => {
    const text: unknown = reply?.[field];
    return typeof text !== 'string' || !text.trim();
  });
  if (missing) throw new Error(`backend_reply_without_${missing}`);
  return reply;
}

function withMessage(reply: {message: string}): BackendActionResult {
  const {message} = withTexts(reply, 'message');
  return {data: {...reply}, summary: message};
}

// The chat, the tool router and the outbox all run actions here, so an action
// gets the same backend call on every path. The switch accepts both the
// configured action ids and the tool backend method names.
export async function runBackendAction(
  type: string,
  query: string,
  options?: BackendRequestOptions,
): Promise<BackendActionResult> {
  const backend = getBackendConnector();
  switch (type) {
    case 'balance_check':
    case 'checkBalance':
    case 'lookupBalance': {
      const reply = await backend.checkBalance('current', options);
      const r = withTexts(reply, 'balance', 'data', 'promos');
      return {
        data: {...r},
        summary: `Your current balance is ${r.balance}. Data remaining: ${r.data}. Active promo: ${r.promos}.`,
      };
    }
    case 'plan_change':
    case 'changePlan':
    case 'activateAddon': {
      // No code picks a plan ID, so the backend gets the words of the request.
      return withMessage(await backend.changePlan('current', '', {...options, request: query}));
    }
    case 'ticket_create':
    case 'createTicket':
    case 'fileClaim':
    case 'disputeTransaction':
      return withMessage(await backend.createTicket(query, options));
    case 'outage_check':
    case 'checkOutage':
      return withMessage(await backend.checkOutage(undefined, options));
    // An account change needs an identity check that the app cannot do, so no
    // request goes to the backend.
    case 'account_action':
      return {data: {}, summary: accountActionReply()};
    default:
      return withMessage(await backend.executeAction(type, {query}, options));
  }
}

async function executeQueuedAction(action: QueueRecord): Promise<string> {
  if (isGovernmentDomain()) throw new Error('no_agency_integration');
  const method = action.backendMethod ?? action.toolName ?? action.type;
  const result = await runBackendAction(method, action.query, {idempotencyKey: action.id});
  return result.summary;
}

export interface SentRequest {
  action: QueueRecord;
  /** The reply of the service. Empty when it refused the request. */
  response: string;
}

class OfflineQueueService {
  private listeners = new Set<(records: QueueRecord[]) => void>();
  private sentListeners = new Set<(sent: SentRequest) => void>();
  private lastPass: Promise<void> | null = null;
  private loaded = false;

  getQueue(): QueueRecord[] {
    const raw = queueStorage().getString(QUEUE_KEY);
    if (!raw) return [];
    let saved: unknown;
    try {
      saved = JSON.parse(raw);
    } catch {
      return [];
    }
    const queue: QueueRecord[] = Array.isArray(saved)
      ? saved.filter(record => typeof record?.type === 'string')
      : [];
    if (!this.loaded) {
      // A record still marked processing at the first load lost its call when
      // the app stopped, so it runs again on the next cycle. Older versions saved
      // a request without asking, so theirs waits for a tap on Retry.
      for (const record of queue) {
        if (record.status !== 'processing' && record.status !== 'pending') continue;
        record.status = record.confirmed ? 'pending' : 'failed';
        if (!record.confirmed) record.errorCode = 'not_confirmed';
      }
      // If this write fails, the next call does all of it again.
      queueStorage().set(QUEUE_KEY, JSON.stringify(queue));
      this.loaded = true;
    }
    return queue;
  }

  private saveQueue(queue: QueueRecord[]) {
    queueStorage().set(QUEUE_KEY, JSON.stringify(queue));
    for (const listener of this.listeners) listener(queue.map(record => ({...record})));
  }

  enqueue(
    type: string,
    query: string,
    chatMessageId: string,
    toolName?: string,
    backendMethod?: string,
  ): QueueRecord {
    if (isGovernmentDomain()) throw new Error('no_agency_integration');
    const action: QueueRecord = {
      id: uuidv4(),
      type,
      toolName,
      backendMethod,
      query,
      createdAt: Date.now(),
      status: 'pending',
      confirmed: true,
      retryCount: 0,
      chatMessageId,
    };
    const queue = this.getQueue();
    queue.push(action);
    this.saveQueue(queue);
    return action;
  }

  /**
   * Sends the waiting requests one after the other, in the order of the person.
   * A second call waits for the first, so two passes never overlap.
   */
  async processQueue(): Promise<SentRequest[]> {
    const passBefore = this.lastPass;
    let end: () => void = () => undefined;
    const pass = new Promise<void>(resolve => (end = resolve));
    this.lastPass = pass;
    try {
      if (passBefore) await passBefore;
      return await this.sendWaiting();
    } finally {
      if (this.lastPass === pass) this.lastPass = null;
      end();
    }
  }

  private async sendWaiting(): Promise<SentRequest[]> {
    const maxRetries = config.queue?.maxRetries ?? 3;
    const results: SentRequest[] = [];
    const tried = new Set<string>();

    // The connection can drop between two requests. The rest then waits.
    while (connectivityService.isOnline()) {
      const next = this.getQueue().find(
        a => a.status === 'pending' && a.retryCount < maxRetries && !tried.has(a.id),
      );
      if (!next) break;
      const action = {...next};
      this.update(action.id, {status: 'processing'});
      let outcome: Partial<QueueRecord>;
      let response = '';
      try {
        response = await executeQueuedAction(action);
        outcome = {
          status: 'completed',
          completedAt: Date.now(),
          errorCode: undefined,
          errorMessage: undefined,
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (NO_ANSWER.has(nameOf(error))) {
          logger.warn('offlineQueue', 'no answer, the request waits', {errorMessage});
          this.update(action.id, {status: 'pending'});
          if (nameOf(error) !== LOST_REPLY) break;
          // One request can crash the server each time. The next one must not wait for it.
          tried.add(action.id);
          continue;
        }
        const retryCount = action.retryCount + 1;
        logger.warn('offlineQueue', 'backend execution failed', {type: action.type, retryCount});
        outcome = {
          status: 'failed',
          retryCount,
          errorMessage,
          errorCode:
            errorMessage === 'no_agency_integration' ? 'no_agency_integration' : 'backend_error',
        };
      }
      // Outside the try, so a storage fault cannot turn a sent request into a failed one.
      const done = this.update(action.id, outcome);
      if (!done) continue;
      results.push({action: done, response});
      for (const listener of this.sentListeners) listener({action: done, response});
    }

    return results;
  }

  /** Tells the listener about each answer of the service, also after a Retry. */
  onSent(listener: (sent: SentRequest) => void): () => void {
    this.sentListeners.add(listener);
    return () => this.sentListeners.delete(listener);
  }

  // Reads the saved queue each time, because the person can add or remove a
  // request while another one is on its way. Null when the record is gone.
  private update(id: string, change: Partial<QueueRecord>): QueueRecord | null {
    const queue = this.getQueue();
    const record = queue.find(candidate => candidate.id === id);
    if (!record) return null;
    Object.assign(record, change);
    this.saveQueue(queue);
    return record;
  }

  retry(id: string): QueueRecord {
    const queue = this.getQueue();
    const action = queue.find(record => record.id === id);
    if (!action) throw new Error('queue_record_not_found');
    if (action.errorCode === 'no_agency_integration') throw new Error('no_agency_integration');
    const maxRetries = config.queue?.maxRetries ?? 3;
    if (action.retryCount >= maxRetries) throw new Error('queue_retry_limit');
    action.status = 'pending';
    action.confirmed = true;
    delete action.errorCode;
    delete action.errorMessage;
    this.saveQueue(queue);
    return action;
  }

  remove(id: string): void {
    // A request that is on its way keeps its receipt, because the server can have it.
    this.saveQueue(
      this.getQueue().filter(record => record.id !== id || record.status === 'processing'),
    );
  }

  subscribe(listener: (records: QueueRecord[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  clear() {
    queueStorage().remove(QUEUE_KEY);
    for (const listener of this.listeners) listener([]);
  }
}

export const offlineQueue = new OfflineQueueService();
