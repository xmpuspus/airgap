// Turns the short options of the package into the configuration of the app.

import type {KBDocument} from '../../../src/types/knowledge';
import type {AirgapOptions, AirgapRecord} from '../index';

export function toDocuments(records: AirgapRecord[]): KBDocument[] {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('airgap-core: records must have at least one record');
  }
  const seen = new Set<string>();
  return records.map(({id, title, content, keywords = [], source}) => {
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

export function toConfig(options: AirgapOptions) {
  const {company, phone, actions = [], noAnswer, meaning} = options;
  if (!company?.trim()) throw new Error('airgap-core: company must be a name');
  if (!phone?.trim()) throw new Error('airgap-core: phone must be a number to call');
  return {
    specVersion: '1.0.0',
    brand: {name: company, botName: company, hotline: phone},
    theme: {primary: '#0E7490', secondary: '#F97316', background: '#FFFFFF'},
    model: {provider: 'llama.cpp', url: 'https://localhost/unused', filename: 'unused'},
    knowledge: {
      directory: 'records',
      search: {
        topK: options.maxRecords ?? 1,
        ...(meaning
          ? {
              model: {
                url: 'https://localhost/provided',
                filename: 'provided',
                sha256: 'provided',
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
      id,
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
