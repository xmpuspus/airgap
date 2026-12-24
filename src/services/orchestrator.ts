import {findRecords} from './meaningSearch';
import {matchesKnowledgeKeyword} from './searchService';
import {routeGeneration, generationAvailable, getMode, rewordsAnswers} from './llmRouter';
import {renderDocs} from './demoLlmService';
import {ensureSourceLine} from '../utils/sourceLine';
import {InferenceProviderError} from './inference/providerResolver';
import type {MessageAudit} from '../types/chat';
import {
  accountActionReply,
  failedRequestReply,
  offlineQueue,
  runBackendAction,
  unfinishedRequestReply,
} from './offlineQueue';
import {isGovernmentDomain} from './actionQueueTypes';
import {connectivityService} from './connectivityService';
import {requiresOnline, getOnlineActionType} from '../utils/onlineCheck';
import {
  getSystemPrompt,
  buildUserMessage,
  formatSearchResults,
  ConversationTurn,
  MODEL_CONTEXT_CHARS,
} from '../utils/promptBuilder';
import {asksForTitle, expandQuery, isFollowUp, recordsForFollowUp} from '../utils/followUpDetector';
import {formatDeviceClock, isClockQuestion} from '../utils/deviceClock';
import {isDoubtCheck} from '../utils/doubtCheck';
import {getAllDocuments, getDocumentById} from '../knowledge';
import type {KBDocument} from '../types/knowledge';
import {
  answerPublicService,
  controlPublicModelOutput,
  isPublicClockQuestion,
  type InputPolicy,
  type PublicSession,
} from '../core/publicService';
import {
  config,
  brand,
  modelConfig,
  prompts,
  quickReplies,
  actions,
  interpolate,
} from '../config/loader';
import {logger} from './logger';
import type {QuickReply} from '../types/chat';
import type {InferenceProviderId} from './inference/types';
import {conversationStore} from './conversationStore';
import {
  checkBlocklist,
  checkConfidence,
  createGroundedTokenGate,
  validateAnswer,
  refusalFor,
} from './safetyLayer';
import {changesSomething, isNo, isYes} from '../utils/actionIntent';
import {showsOutbox} from '../utils/appChrome';
import {executeTool, findToolForQuery, NEEDS_CONNECTION_REPLY, type ToolDefinition} from './tools';
import {getDegradedModePrefix, getStalenessInfo} from './syncService';
import {recordTurn} from './telemetry';
import {
  recordTurn as metricsRecordTurn,
  recordZeroHit,
  recordLowConfidence,
  recordToolCallResult,
  recordLlmLatency,
  recordToolLatency,
} from './metrics';

// A queued action always gets a reply. This text applies when the template
// has no prompts.queued.
const DEFAULT_QUEUED_REPLY =
  'This needs a connection. I saved your request and will send it when the device is back online.\n\nQueued: {{actionLabel}}';

function queuedReply(actionLabel: string): string {
  const template = prompts.queued?.trim() ? prompts.queued : DEFAULT_QUEUED_REPLY;
  // A replacer function keeps a "$" pattern in the label as written.
  return interpolate(template, config).replaceAll('{{actionLabel}}', () => actionLabel);
}

const THANKS = ['thanks', 'thank you', 'salamat', 'maraming salamat'];

/** The short form of small talk, so "ok, thank you so much!" is "thank you" and "hi there" is "hi". */
function smallTalk(text: string): string {
  return text
    .toLowerCase()
    .replace(/[!.,?\s]+/g, ' ')
    .trim()
    .replace(/^(?:ok|okay|great|perfect|cool|nice|alright) (?=thank|salamat|maraming|bye)/, '')
    .replace(/ (?:so much|very much|a lot|again|po|there)$/, '');
}

// Thanks and goodbye count as greetings, but each gets its own reply.
function farewellReply(text: string): string | null {
  const word = smallTalk(text);
  if (THANKS.includes(word)) {
    return 'You are welcome. Ask another question any time.';
  }
  if (['bye', 'goodbye'].includes(word)) return 'Goodbye. Ask again any time.';
  return null;
}

// Date and time come from the device clock, never from a model or a record.
function deviceClockReply(): string {
  const clock = formatDeviceClock(new Date(), config.locale?.language ?? 'en');
  return `It is ${clock} on this device's clock. I have no clock of my own, and each record shows the date it was checked.`;
}

export interface OrchestratorResponse {
  text: string;
  source: 'llm' | 'search' | 'system' | 'queue' | 'tool' | 'refusal';
  suggestedReplies?: QuickReply[];
  queuedActionId?: string;
  /** Audit metadata, consumed by the observability dev panel and the BFF telemetry endpoint. */
  audit?: {
    kbDocIds: string[];
    confidence: number;
    responseReason?: MessageAudit['responseReason'];
    answerPath?: MessageAudit['answerPath'];
    sources?: MessageAudit['sources'];
    toolName?: string;
    refusalReason?: string;
    groundingIssues?: string[];
    providerId?: InferenceProviderId;
    modelIdentity?: string;
    providerFailure?: MessageAudit['providerFailure'];
  };
}

// Conversation history is loaded after secure storage opens.
let conversationHistory: ConversationTurn[] = [];
let historyLoaded = false;

function loadHistory(): ConversationTurn[] {
  try {
    return conversationStore.load().turns;
  } catch {
    logger.warn('orchestrator', 'Failed to load conversation history from MMKV');
  }
  return [];
}

function ensureHistoryLoaded(): void {
  if (historyLoaded) return;
  conversationHistory = loadHistory();
  historyLoaded = true;
}

function saveHistory() {
  try {
    conversationStore.saveTurns(conversationHistory);
  } catch {
    logger.warn('orchestrator', 'Failed to save conversation history to MMKV');
  }
}

export function getConversationHistory(): ConversationTurn[] {
  ensureHistoryLoaded();
  return conversationHistory;
}

// The last answer that came from records, so a doubt check can repeat it.
let lastRecordAnswer: {text: string; records: KBDocument[]} | null = null;
let publicSession: PublicSession = {};

export function clearConversationHistory(): void {
  ensureHistoryLoaded();
  conversationHistory = [];
  lastRecordAnswer = null;
  pendingRequest = null;
  publicSession = {};
  conversationStore.clear();
}

/**
 * Removes an answer that arrived after the person cleared the conversation. What the
 * person asked in the meantime stays, also a request that waits for a yes.
 */
export function dropLateAnswer(question: string, answer: string): void {
  ensureHistoryLoaded();
  const last = (role: ConversationTurn['role'], isLate: (text: string) => boolean) =>
    conversationHistory.map(turn => turn.role === role && isLate(turn.text)).lastIndexOf(true);
  // The person can ask the same again after the clear, so only the newest two turns go.
  const late = [
    last('user', text => text === question.trim()),
    last('bot', text => answer.endsWith(text)),
  ];
  conversationHistory = conversationHistory.filter((_turn, i) => !late.includes(i));
  if (lastRecordAnswer && answer.endsWith(lastRecordAnswer.text)) lastRecordAnswer = null;
  saveHistory();
}

export interface ProcessMessageHooks {
  onToken?: (token: string) => void;
  onToolStart?: (toolName: string) => void;
  onToolEnd?: (toolName: string, ok: boolean) => void;
}

export async function processMessage(
  userText: string,
  hooks: ProcessMessageHooks = {},
): Promise<OrchestratorResponse> {
  ensureHistoryLoaded();
  const dropsRequest = pendingRequest !== null && !isYes(userText) && !isNo(userText);
  const response = await processMessageInner(userText, hooks);
  if (dropsRequest) {
    response.text = `I did not send your earlier request.\n\n${response.text}`;
  }
  return finalizeResponse(userText, response);
}

interface ActionRequest {
  query: string;
  label: string;
  tool?: ToolDefinition;
  actionType?: string;
}

// The request that waits for a yes. It stays in memory only, so a restart
// drops it and a later "yes" cannot send an old request.
let pendingRequest: ActionRequest | null = null;

function findActionRequest(text: string): ActionRequest | null {
  const tool = findToolForQuery(text);
  if (tool) return {query: text, label: tool.description, tool};
  const actionType = requiresOnline(text) ? getOnlineActionType(text) : null;
  if (!actionType) return null;
  // The question must name the change, also when a lookup has the same id.
  const sameId = actions.filter(a => a.id === actionType);
  const label = (sameId.find(changesSomething) ?? sameId[0])?.label ?? actionType;
  return {query: text, label, actionType};
}

function needsConfirmation({tool, actionType}: ActionRequest): boolean {
  if (tool) return changesSomething(tool);
  // An account action only names the hotline and sends nothing.
  if (actionType === 'account_action') return false;
  // The check at the start only logs two actions with one id, so a lookup must not hide a change.
  const sameId = actions.filter(a => a.id === actionType);
  return sameId.length === 0 || sameId.some(changesSomething);
}

interface Question {
  text: string;
  suggestedReplies: QuickReply[];
}

function confirmationQuestion({label, query}: ActionRequest): Question {
  return {
    text: `Do you want me to send this request?\n\n**${label}**\n"${query}"\n\nI will send it only if you say yes.`,
    suggestedReplies: [
      {title: 'Yes, send it', value: 'Yes, send it'},
      {title: 'No', value: 'No, do not send it'},
    ],
  };
}

/** The question that still waits for a yes. A message from elsewhere must repeat it. */
export function waitingQuestion(): Question | null {
  return pendingRequest && confirmationQuestion(pendingRequest);
}

// Runs a lookup, or a request that the person confirmed. The backend writes
// the summary, so the amounts and dates in it reach the screen unchanged.
async function runActionRequest(
  {tool, actionType, query, label}: ActionRequest,
  userText: string,
  hooks: ProcessMessageHooks,
): Promise<OrchestratorResponse> {
  const answer = (response: OrchestratorResponse): OrchestratorResponse => {
    addToHistory('user', userText);
    addToHistory('bot', response.text);
    return response;
  };

  if (tool) {
    hooks.onToolStart?.(tool.name);
    const toolStart = Date.now();
    const result = await executeTool(tool, query);
    recordToolLatency(Date.now() - toolStart);
    recordToolCallResult(result.ok);
    hooks.onToolEnd?.(tool.name, result.ok);

    if (result.queuedActionId) {
      return answer({
        text: queuedReply(label),
        source: 'queue',
        queuedActionId: result.queuedActionId,
        audit: {kbDocIds: [], confidence: 1, toolName: tool.name},
      });
    }
    if (!result.ok) {
      return answer({
        text: result.summary ?? unfinishedRequestReply(),
        source: 'refusal',
        audit: {
          kbDocIds: [],
          confidence: 0,
          toolName: tool.name,
          refusalReason: 'ungrounded_answer',
        },
      });
    }
    return answer({
      text: result.summary ?? 'Done.',
      source: 'tool',
      audit: {kbDocIds: [`tool:${tool.name}`], confidence: 1, toolName: tool.name},
    });
  }

  // An account change needs an identity check that the outbox cannot do, so
  // it gets its answer at once instead of a place in the queue.
  if (actionType === 'account_action') {
    return answer({text: accountActionReply(), source: 'system'});
  }
  if (!connectivityService.isOnline()) {
    if (!showsOutbox(config.features)) {
      return answer({text: NEEDS_CONNECTION_REPLY, source: 'system'});
    }
    const action = offlineQueue.enqueue(actionType!, query, '');
    return answer({text: queuedReply(label), source: 'queue', queuedActionId: action.id});
  }
  try {
    const {summary} = await runBackendAction(actionType!, query);
    return answer({text: summary, source: 'system'});
  } catch (err) {
    logger.warn('orchestrator', 'Online action failed', {actionType, err: String(err)});
    const isChange = needsConfirmation({query, label, actionType});
    return answer({text: failedRequestReply(err, isChange), source: 'system'});
  }
}

async function processMessageInner(
  userText: string,
  hooks: ProcessMessageHooks,
): Promise<OrchestratorResponse> {
  const onToken = hooks.onToken;
  const text = userText.trim();
  // The next message settles a waiting request. Anything but a yes drops it.
  const waiting = pendingRequest;
  pendingRequest = null;

  // Configured safety applies before every domain's retrieval or provider.
  const block = checkBlocklist(text);
  if (block.blocked && block.reason) {
    publicSession = {};
    lastRecordAnswer = null;
    const refusalText = refusalFor(block.reason);
    addToHistory('user', text);
    addToHistory('bot', refusalText);
    return {
      text: refusalText,
      source: 'refusal',
      audit: {kbDocIds: [], confidence: 0, refusalReason: block.reason},
    };
  }

  // Government examples have no agency integration. The shared core decides
  // answerability, freshness, doubt and tool unavailability before any provider.
  if (isGovernmentDomain()) {
    // A greeting at any point gets the bot's own name and the topics, not a
    // missing-record reply.
    if (isGreeting(text)) {
      const response =
        farewellReply(text) ??
        `Hello! I'm ${brand.botName}. Pick a topic below or type your question.`;
      publicSession = {};
      lastRecordAnswer = null;
      addToHistory('user', text);
      addToHistory('bot', response);
      return {text: response, source: 'system', suggestedReplies: quickReplies as QuickReply[]};
    }
    if (isPublicClockQuestion(text) || isClockQuestion(text)) {
      const response = deviceClockReply();
      publicSession = {};
      lastRecordAnswer = null;
      addToHistory('user', text);
      addToHistory('bot', response);
      return {
        text: response,
        source: 'system',
        audit: {kbDocIds: [], confidence: 0, responseReason: 'device_clock'},
      };
    }
    const records = getAllDocuments();
    const demoDate = getMode() === 'demo' ? config.knowledge.demoRecordsDate : undefined;
    const planned = answerPublicService(
      text,
      records,
      publicSession,
      (config as typeof config & {safety?: InputPolicy}).safety,
      demoDate ? new Date(demoDate) : new Date(),
    );
    let reply = planned.answer;
    let source: OrchestratorResponse['source'] =
      planned.answerPath === 'record'
        ? 'search'
        : planned.answerPath === 'refusal'
        ? 'refusal'
        : 'system';
    let providerFailure: MessageAudit['providerFailure'];
    let providerId: InferenceProviderId | undefined;
    let modelIdentity: string | undefined;
    const selected = records.filter(record => planned.recordIds.includes(record.id));
    if (
      planned.answerPath === 'record' &&
      planned.reason === 'supported_record' &&
      rewordsAnswers() &&
      (await generationAvailable())
    ) {
      try {
        const generated = await routeGeneration(
          'Return the complete supplied public record, verbatim, to answer the question. Do not add facts.',
          buildUserMessage(text, selected, conversationHistory, {
            contextChars: recordContextChars(),
          }),
        );
        providerId = generated.providerId;
        modelIdentity = generated.modelIdentity;
        const controlled = controlPublicModelOutput(generated.text, planned, selected);
        reply = controlled.answer;
        // The strict gate in the core keeps the record unless the model copied
        // it exactly. The answer card says which happened.
        if (controlled.fallback) {
          providerFailure = {
            providerId,
            reason: 'not_exact_copy',
            message: 'the model reply was not an exact copy of the record',
          };
        } else {
          source = 'llm';
        }
      } catch (err) {
        providerFailure =
          err instanceof InferenceProviderError
            ? {providerId: err.providerId, reason: err.reason, message: err.message}
            : {reason: 'generation_failed', message: String(err)};
      }
    }
    // The reply arrives whole with its audit. Nothing streams, so the raw
    // source link never shows before the answer card.
    addToHistory('user', text);
    addToHistory('bot', reply);
    return {
      text: reply,
      source,
      audit: {
        kbDocIds: planned.recordIds,
        sources: planned.sources,
        answerPath: planned.answerPath,
        responseReason: planned.reason,
        confidence: planned.answerPath === 'record' ? 1 : 0,
        ...(planned.answerPath === 'refusal' ? {refusalReason: planned.reason} : {}),
        ...(providerFailure ? {providerFailure} : {}),
        ...(providerId ? {providerId, modelIdentity} : {}),
      },
    };
  }

  if (waiting && isYes(text)) return runActionRequest(waiting, text, hooks);
  if (waiting && isNo(text)) {
    const response = 'I did not send it. You can ask me something else.';
    addToHistory('user', text);
    addToHistory('bot', response);
    return {text: response, source: 'system'};
  }
  // The "Yes, send it" button stays in the chat after a restart or a first tap.
  if (!waiting && isYes(text) && /\bsend\b/i.test(text)) {
    const response =
      'I do not have a request to send, so I sent nothing now. If you still need it, type your request again.';
    addToHistory('user', text);
    addToHistory('bot', response);
    return {text: response, source: 'system'};
  }

  // A greeting or thanks gets a reply and the quick replies, not a search.
  if (isGreeting(text)) {
    const response =
      farewellReply(text) ??
      `Hi there! I'm your ${brand.name} support assistant. How can I help you today?`;
    lastRecordAnswer = null;
    addToHistory('user', text);
    addToHistory('bot', response);
    return {
      text: response,
      source: 'system',
      suggestedReplies: quickReplies as QuickReply[],
    };
  }

  // A doubt check repeats the last record-backed answer from the record
  // store. The model is not asked again, so the answer cannot move. Any other
  // kind of answer clears the memory, so a doubt after a refusal gets no replay.
  const previousRecordAnswer = lastRecordAnswer;
  lastRecordAnswer = null;
  if (isDoubtCheck(text) && previousRecordAnswer) {
    // A sync can change or remove a record after the app showed it.
    const {records} = previousRecordAnswer;
    const current = records.flatMap(record => getDocumentById(record.id) ?? []);
    if (current.length === 0) {
      const gone = interpolate(
        'That information is no longer in my records, so I cannot say that it is still right. Call {{hotline}} to check it.',
        config,
      );
      addToHistory('user', text);
      addToHistory('bot', gone);
      return {text: gone, source: 'system', audit: {kbDocIds: [], confidence: 0}};
    }
    const changed =
      current.length < records.length ||
      current.some(
        ({title, content}, i) => title !== records[i].title || content !== records[i].content,
      );
    if (changed) lastRecordAnswer = {text: formatSearchResults(current), records: current};
    else lastRecordAnswer = previousRecordAnswer;
    const response = `${
      changed
        ? 'This changed since my last answer. It now says:'
        : 'Yes. The record has not changed:'
    }\n\n${lastRecordAnswer.text}`;
    addToHistory('user', text);
    addToHistory('bot', response);
    return {
      text: response,
      source: 'search',
      audit: {kbDocIds: current.map(record => record.id), confidence: 1},
    };
  }

  if (isClockQuestion(text)) {
    const response = deviceClockReply();
    addToHistory('user', text);
    addToHistory('bot', response);
    return {text: response, source: 'system'};
  }

  // Configured tools and actions match by keyword. Code picks them, never a
  // model, and one that changes something waits for a yes.
  const request = findActionRequest(text);
  if (request) {
    if (!needsConfirmation(request)) return runActionRequest(request, text, hooks);
    pendingRequest = request;
    const question = confirmationQuestion(request);
    addToHistory('user', text);
    addToHistory('bot', question.text);
    return {
      ...question,
      source: 'system',
      audit: {
        kbDocIds: [],
        confidence: 1,
        toolName: request.tool?.name,
        responseReason: 'awaiting_confirmation',
      },
    };
  }

  // A follow-up gets the earlier topic added, so the search can find the record.
  // A question that equals a record keyword is a new topic even when short,
  // so "sino ka" after another topic still gets the identity record.
  let searchQuery = text;
  const followUp =
    !matchesKnowledgeKeyword(text) &&
    !asksForTitle(text, getAllDocuments()) &&
    isFollowUp(text, conversationHistory);
  if (followUp) {
    searchQuery = expandQuery(text, conversationHistory);
  }

  // The depth comes from knowledge.search.topK, so a template can keep each answer to one record.
  let finalResults = await findRecords(searchQuery);

  // If the last topic does not fit, search for the question alone.
  if (followUp) {
    // A sync can change a record after the app showed it, so only its search scores are kept.
    const shown = previousRecordAnswer?.records.flatMap(({id, metadata}) => {
      const now = getDocumentById(id);
      const {score, closeness} = metadata ?? {};
      return now ? {...now, metadata: {...now.metadata, score, closeness}} : [];
    });
    finalResults = await recordsForFollowUp(text, {
      withTopic: finalResults,
      shown,
      findAlone: () => findRecords(text),
    });
  }

  // A local model, cloud model, or the demo formatter phrases the records when
  // one is available. Demo mode loads no model and streams a deterministic
  // reply built from finalResults.
  let generationFailure: MessageAudit['providerFailure'];
  // A record marked verbatim answers as written. An identity statement or a
  // legal notice must not change between runs, so no model phrases it.
  const verbatim = finalResults[0]?.metadata?.verbatim === true;
  if (!verbatim && (await generationAvailable()) && finalResults.length > 0) {
    // Safety: when the template sets a confidence threshold, a weak retrieval
    // refuses before any text streams to the screen.
    const retrieval = checkConfidence(finalResults);
    if (!retrieval.confident) {
      const refusalText = refusalFor('low_confidence');
      addToHistory('user', text);
      addToHistory('bot', refusalText);
      return {
        text: refusalText,
        source: 'refusal',
        audit: {
          kbDocIds: finalResults.map(d => d.id),
          confidence: retrieval.confidence,
          refusalReason: 'low_confidence',
        },
      };
    }
    try {
      const systemPrompt = getSystemPrompt();
      const userMessage = buildUserMessage(text, finalResults, conversationHistory, {
        contextChars: recordContextChars(),
      });
      // Stream only text that the grounding check has already passed.
      const gate = createGroundedTokenGate(finalResults, onToken, {question: text});
      const llmStart = Date.now();
      const {
        text: generated,
        providerId,
        modelIdentity,
      } = await routeGeneration(systemPrompt, userMessage, gate.onToken);
      recordLlmLatency(Date.now() - llmStart);
      // The document provider reads the records back out of the prompt. A record
      // that holds the words of the prompt would lose text on that way.
      const response = rewordsAnswers() ? generated : renderDocs(finalResults);

      // Safety: validate the generated answer against the retrieved KB
      const verdict = validateAnswer(response, finalResults, {question: text});
      if (verdict.allow && !gate.halted) {
        const cited = ensureSourceLine(response, finalResults[0]);
        addToHistory('user', text);
        addToHistory('bot', cited);
        lastRecordAnswer = {text: cited, records: finalResults};
        return {
          text: cited,
          source: 'llm',
          audit: {
            kbDocIds: finalResults.map(d => d.id),
            confidence: verdict.confidence,
            providerId,
            modelIdentity,
          },
        };
      }
      // The records answer instead, and the chip says why the model did not.
      generationFailure = {
        providerId,
        reason: 'ungrounded',
        message: verdict.issues[0] ?? 'Streamed text failed the grounding check',
      };
    } catch (err) {
      logger.warn('orchestrator', 'LLM generation failed, falling back to search', {
        err: String(err),
      });
      // The answer chip tells the user why records answered instead of the model.
      generationFailure =
        err instanceof InferenceProviderError
          ? {providerId: err.providerId, reason: err.reason, message: err.message}
          : {reason: 'generation_failed', message: String(err)};
    }
  }

  // Without a model answer that passed the checks, the records answer as written.
  if (finalResults.length > 0) {
    const response = formatSearchResults(finalResults);
    addToHistory('user', text);
    addToHistory('bot', response);
    lastRecordAnswer = {text: response, records: finalResults};
    return {
      text: response,
      source: 'search',
      audit: {
        kbDocIds: finalResults.map(d => d.id),
        confidence: 1,
        ...(generationFailure ? {providerFailure: generationFailure} : {}),
      },
    };
  }

  // No record matched, so the fallback prompt lists what the bot can help with.
  const response = interpolate(prompts.fallback, config);
  addToHistory('user', text);
  addToHistory('bot', response);
  return {
    text: response,
    source: 'system',
    suggestedReplies: quickReplies as QuickReply[],
    audit: {kbDocIds: [], confidence: 0},
  };
}

// A record shown as the answer must be whole. A model that rewords records gets
// the cap that small on-device contexts need.
export function recordContextChars(): number | null {
  return rewordsAnswers() ? modelConfig.recordChars ?? MODEL_CONTEXT_CHARS : null;
}

function addToHistory(role: 'user' | 'bot', text: string) {
  ensureHistoryLoaded();
  conversationHistory.push({role, text});
  // Keep only last 6 turns (3 exchanges) to stay within context budget
  if (conversationHistory.length > 6) {
    conversationHistory = conversationHistory.slice(-6);
  }
  saveHistory();
}

// The dev panel counts a turn below this confidence as low confidence. It
// does not gate answers; the safety layer has its own threshold.
const LOW_CONFIDENCE_METRIC = 0.5;

/**
 * Final polish on every orchestrator response:
 *   - Prepend the degraded-mode staleness banner if the KB has not been
 *     synced in >24h. Tool, refusal, and queue replies skip it because none
 *     of them shows KB content.
 *   - Record telemetry for the turn (PII-safe)
 * Returns a new response object with the possibly-augmented text.
 */
function finalizeResponse(userText: string, response: OrchestratorResponse): OrchestratorResponse {
  let text = response.text;
  if (response.source !== 'tool' && response.source !== 'refusal' && response.source !== 'queue') {
    const prefix = getDegradedModePrefix();
    if (prefix) text = prefix + text;
  }

  // In-process metrics rollup for the dev panel.
  metricsRecordTurn(response.source);
  if ((response.audit?.kbDocIds ?? []).length === 0) recordZeroHit();
  if ((response.audit?.confidence ?? 0) < LOW_CONFIDENCE_METRIC) recordLowConfidence();

  const {kbVersion} = getStalenessInfo();
  try {
    recordTurn({
      query: userText,
      answer: text,
      kbVersion: kbVersion ?? undefined,
      retrievedDocIds: response.audit?.kbDocIds ?? [],
      confidence: response.audit?.confidence ?? 0,
      toolCalls: response.audit?.toolName ? [response.audit.toolName] : undefined,
      refusalReason: response.audit?.refusalReason,
    });
  } catch {
    // telemetry never breaks the user-facing flow
  }

  return {...response, text};
}

function isGreeting(text: string): boolean {
  const greetings = [
    'hi',
    'hello',
    'hey',
    'good morning',
    'good afternoon',
    'good evening',
    'howdy',
    'yo',
    'sup',
    'hola',
    'kamusta',
    'musta',
    'bye',
    'goodbye',
    ...THANKS,
  ];
  return greetings.includes(smallTalk(text));
}
