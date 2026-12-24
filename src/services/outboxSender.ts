import {AppState} from 'react-native';
import type {QuickReply} from '../types/chat';
import {t} from '../utils/i18n';
import {connectivityService} from './connectivityService';
import {logger} from './logger';
import {offlineQueue} from './offlineQueue';
import {waitingQuestion} from './orchestrator';

/**
 * Sends the saved requests when the app starts online, when the connection is
 * back, and when the person returns to the app. `tell` gets each reply for the
 * person, also the reply to a tap on Retry. Returns a stop function.
 */
export function startOutboxSender(
  tell: (text: string, suggestedReplies?: QuickReply[]) => void,
): () => void {
  let stopped = false;
  const send = () => {
    offlineQueue.processQueue().catch(err => {
      logger.warn('outboxSender', 'Could not send the outbox', {err: String(err)});
    });
  };

  const stopListening = offlineQueue.onSent(({action, response}) => {
    tell(
      action.status === 'completed'
        ? `${t('outbox.sent', 'I sent your saved request:')} ${response}`
        : t('outbox.notSent', 'I could not send your saved request. Open the Outbox to try again.'),
    );
    // An "ok" to this message must not count as the yes to another request.
    const question = waitingQuestion();
    if (question) tell(question.text, question.suggestedReplies);
  });
  const unsubscribe = connectivityService.addListener(online => {
    if (online) send();
  });
  // A service that was down does not change the connection of the phone.
  const appState = AppState.addEventListener('change', state => {
    if (state === 'active') send();
  });
  connectivityService.checkOnline().then(online => {
    if (online && !stopped) send();
  });

  return () => {
    stopped = true;
    stopListening();
    unsubscribe();
    appState.remove();
  };
}
