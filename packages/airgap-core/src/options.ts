// Turns the short options of the package into the configuration of the app.

import type {KBDocument} from '../../../src/types/knowledge';
import type {AirgapOptions, AirgapRecord} from '../index';

export function toDocuments(records: AirgapRecord[]): KBDocument[] {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('airgap-core: records must have at least one record');
  }
  const seen = new Set<string>();
  return records.map(record => {
    const {id, keywords = [], source} = record;
    // The app shows a record without the line ends around it.
    const title = record.title?.trim();
    const content = record.content?.trim();
    if (!id || !title || !content) {
      throw new Error('airgap-core: each record needs an id, a title and content');
    }
    if (seen.has(id)) throw new Error(`airgap-core: two records with the id "${id}"`);
    seen.add(id);
    return {
      id,
      title,
      content,
      category: 'faq',
      keywords,
      tags: [],
      metadata: source ? {source} : {},
    };
  });
}

// The app has actions of its own, such as "createTicket". With this in front, an id of the
// caller never matches one of them.
export const OWN = 'own:';

// setTimeout() uses 1 ms for a longer time.
const LONGEST_TIMER = 2 ** 31 - 1;

export function toConfig(options: AirgapOptions) {
  const {company, phone, actions = [], maxRecords = 1, noAnswer, meaning, storage} = options;
  const {sendTimeoutMs = 15_000} = options;
  if (!company?.trim()) throw new Error('airgap-core: company must be a name');
  if (!phone?.trim()) throw new Error('airgap-core: phone must be a number to call');
  if (maxRecords !== 1 && maxRecords !== 2) {
    throw new Error('airgap-core: maxRecords must be 1 or 2');
  }
  if (!(sendTimeoutMs > 0 && sendTimeoutMs <= LONGEST_TIMER)) {
    throw new Error('airgap-core: sendTimeoutMs must be a number of milliseconds above 0');
  }
  // With one id for a lookup and a change, the change would go out without a yes.
  const twice = actions.find(({id}, i) => actions.findIndex(other => other.id === id) < i);
  if (twice) throw new Error(`airgap-core: two actions with the id "${twice.id}"`);
  // AsyncStorage gives promises, and the outbox would be lost without an error.
  const value: unknown = storage?.getItem('airgap');
  if (value instanceof Promise) {
    value.catch(() => {});
    throw new Error('airgap-core: storage must answer at once, and this one gives a promise');
  }
  if (meaning && !meaning.model?.trim()) {
    throw new Error('airgap-core: meaning.model must be the name of your embedding model');
  }
  return {
    specVersion: '1.0.0',
    brand: {name: company, botName: company, hotline: phone},
    theme: {primary: '#0E7490', secondary: '#F97316', background: '#FFFFFF'},
    model: {provider: 'llama.cpp', url: 'https://localhost/unused', filename: 'unused'},
    knowledge: {
      directory: 'records',
      search: {
        topK: maxRecords,
        ...(meaning
          ? {
              model: {
                url: 'https://localhost/provided',
                filename: 'provided',
                // The saved numbers of the records belong to one model.
                sha256: meaning.model,
                queryPrompt: meaning.queryPrompt ?? '{text}',
                recordPrompt: meaning.recordPrompt ?? '{title}. {text}',
                minScore: meaning.minScore,
              },
            }
          : {}),
      },
    },
    prompts: {
      system: 'unused',
      welcome: 'unused',
      fallback: noAnswer ?? `I did not find that. Call ${company} at ${phone}.`,
    },
    onboarding: {},
    quickReplies: [],
    actions: actions.map(({id, label, keywords, changesSomething = true}) => ({
      id: OWN + id,
      label,
      keywords,
      requiresOnline: true,
      stateChanging: changesSomething,
    })),
    support: [],
    backend: {type: 'mock'},
    llm: {mode: 'offline-only', answerStyle: 'records'},
    // Only a call of retry() sends a failed request again, so it needs no limit.
    queue: {maxRetries: Infinity},
  };
}
