// The app's own request code, for a web page. build.mjs bundles this file once
// for each template and swaps the native modules for the browser versions in
// native.mjs. Nothing here answers a question by itself.

import {brand, config, interpolate, prompts, quickReplies} from '../../src/config/loader';
import {isPublicRecord} from '../../src/core/publicService';
import {getAllDocuments, getDocumentById, replaceKnowledgeFromBundle} from '../../src/knowledge';
import {isGovernmentDomain} from '../../src/services/actionQueueTypes';
import {connectivityService} from '../../src/services/connectivityService';
import {offlineQueue} from '../../src/services/offlineQueue';
import {
  clearConversationHistory,
  processMessage,
  waitingQuestion,
} from '../../src/services/orchestrator';
import {initializeSecureStorage} from '../../src/services/secureStorage';
import {getProvenanceView} from '../../src/components/chat/provenanceView';
import {describeSourceMetadata} from '../../src/components/chat/sourceMetadata';
import {toolDisplayName} from '../../src/components/chat/toolDisplayName';
import {markdownToDocs} from '../../scripts/lib/sections';

export interface DemoAnswer {
  text: string;
  label: string;
  detail?: string;
  replies: Array<{title: string; value: string}>;
  records: Array<{id: string; title: string; content: string; url?: string; checked?: string}>;
}

async function ask(text: string): Promise<DemoAnswer> {
  const response = await processMessage(text);
  const ids = (response.audit?.kbDocIds ?? []).filter(id => !id.startsWith('tool:'));
  const records = ids.flatMap(id => {
    const doc = getDocumentById(id);
    if (!doc) return [];
    const source = describeSourceMetadata(doc.metadata);
    return [
      {
        id,
        title: doc.title,
        content: doc.content,
        url: source?.url?.startsWith('https://') ? source.url : undefined,
        checked: source?.checkedLabel,
      },
    ];
  });
  const view = getProvenanceView({
    source: response.source,
    docIds: ids,
    providerId: response.audit?.providerId,
  });
  return {
    text: response.text,
    label: view.sourceLabel,
    detail: view.factLabel,
    replies: response.suggestedReplies ?? [],
    records,
  };
}

/** Swaps the sample records for text that the visitor pastes. It stays in memory. */
function useOwnText(text: string): {count: number; titles: string[]} {
  const docs = markdownToDocs(text, {name: 'your-text', source: 'Your text'});
  if (docs.length === 0) throw new Error('Paste some text first.');
  replaceKnowledgeFromBundle(JSON.stringify({files: {'your-text.json': JSON.stringify(docs)}}));
  clearConversationHistory();
  return {count: docs.length, titles: docs.map(doc => doc.title)};
}

function outbox() {
  return offlineQueue.getQueue().map(({id, toolName, type, query, status}) => ({
    id,
    label: toolDisplayName(toolName ?? type),
    query,
    status,
  }));
}

const api = {
  ready: initializeSecureStorage(),
  ask,
  useOwnText,
  outbox,
  sendOutbox: () => offlineQueue.processQueue(),
  waitingQuestion,
  isOnline: () => connectivityService.isOnline(),
  onConnection: (listener: (online: boolean) => void) => connectivityService.addListener(listener),
  clear: clearConversationHistory,
  brand,
  theme: config.theme,
  recordsDate: config.knowledge.demoRecordsDate,
  // The government sample answers only from records with saved evidence.
  recordCount: () =>
    getAllDocuments().filter(doc => !isGovernmentDomain() || isPublicRecord(doc)).length,
  welcome: interpolate(prompts.welcome, config),
  quickReplies,
};

export type DemoEngine = typeof api;

(globalThis as unknown as {airgap: DemoEngine}).airgap = api;
