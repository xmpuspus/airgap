/** One approved answer. The app shows `content` as written. */
export interface AirgapRecord {
  id: string;
  title: string;
  content: string;
  /** Other words that people use for this topic. */
  keywords?: string[];
  /** Where the content comes from, for example a page address. */
  source?: string;
}

/** Something that your own backend does. Code matches the keywords. No model picks an action. */
export interface AirgapAction {
  id: string;
  /** Shown when the app asks for a yes, for example "Cancel an order". */
  label: string;
  keywords: string[];
  /** False for a lookup that only reads. The default is true, and it asks for a yes first. */
  changesSomething?: boolean;
}

export interface AirgapRequest {
  action: string;
  /** What the person typed. */
  text: string;
  /** Set for a request from the outbox. Use it to drop a repeat of the same request. */
  requestId?: string;
}

/** Storage that answers at once, such as `expo-sqlite/localStorage` or `localStorage`. */
export interface AirgapStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Search by meaning with an embedding model that your app runs. */
export interface AirgapMeaning {
  /** The name of the model. With another name, `prepare()` reads all records again. */
  model: string;
  embed(text: string): Promise<number[]>;
  /** A question below this closeness, from 0 to 1, gets no record. It depends on the model. */
  minScore: number;
  /** Text for a question. The default is "{text}". */
  queryPrompt?: string;
  /** Text for a record. The default is "{title}. {text}". */
  recordPrompt?: string;
}

export interface AirgapOptions {
  company: string;
  /** The number to call when the app has no answer. */
  phone: string;
  records: AirgapRecord[];
  actions?: AirgapAction[];
  /**
   * Runs an action on your backend and returns the text to show. A blank text counts as a refusal.
   * An error with the name `TypeError`, `AbortError`, `TimeoutError` or `LostReplyError` means that no
   * answer came, so a request from the outbox waits for the next `sendOutbox()`. After a
   * `LostReplyError`, the outbox still sends the next request. Any other error means a refusal.
   */
  send?(request: AirgapRequest): Promise<string>;
  /** How long to wait for `send`, in milliseconds. The default is 15000. */
  sendTimeoutMs?: number;
  /** The default is true. Without it, a request never waits in the outbox. */
  isOnline?(): boolean;
  /** Keeps the outbox and the conversation. The default is memory only. */
  storage?: AirgapStorage;
  /**
   * The start of each key in the storage. The default is "airgap". Use another one for each person
   * who signs in, and for each instance. Two instances with one key can send a request twice.
   */
  storageKey?: string;
  /** Records in one answer. The default is 1. */
  maxRecords?: 1 | 2;
  /** Reply when no record fits. The default gives the company and the phone number. */
  noAnswer?: string;
  meaning?: AirgapMeaning;
}

export interface Answer {
  /**
   * - `record`: approved records, as written
   * - `confirm`: the app waits for a yes before it sends a request
   * - `sent`: the reply of your backend
   * - `failed`: your backend refused the request or did not answer. The outbox does not keep it
   * - `queued`: the request waits in the outbox
   * - `none`: no record fits
   * - `refused`: a safety rule stopped the question
   * - `message`: a greeting or a similar reply
   */
  kind: 'record' | 'confirm' | 'sent' | 'failed' | 'queued' | 'none' | 'refused' | 'message';
  /** Plain text to show. */
  text: string;
  records: AirgapRecord[];
  /** Replies to offer as buttons under this answer. Remove them when the next answer comes. */
  replies: string[];
}

export interface OutboxItem {
  id: string;
  action: string;
  label: string;
  text: string;
  status: 'waiting' | 'sending' | 'failed';
}

export interface Airgap {
  ask(text: string): Promise<Answer>;
  /** Requests that did not go out yet. */
  outbox(): OutboxItem[];
  /** Sends the waiting requests. Call it when the connection is back. */
  sendOutbox(): Promise<Array<{id: string; action: string; reply: string}>>;
  /** Puts a failed request back in the line. The next `sendOutbox()` sends it. */
  retry(id: string): void;
  /** Removes a request from the outbox, unless it is on its way. */
  remove(id: string): void;
  /** Replaces all records. */
  setRecords(records: AirgapRecord[]): void;
  /** Reads all records with the embedding function. Until then, search uses words. */
  prepare(): Promise<boolean>;
  /** Forgets the conversation. The outbox stays. */
  clear(): void;
  /**
   * Deletes the conversation and the outbox, for example when the person signs out. An `ask()` that is
   * still running then still gives its answer, so do not show it to the next person.
   */
  forget(): void;
}

export function createAirgap(options: AirgapOptions): Airgap;
