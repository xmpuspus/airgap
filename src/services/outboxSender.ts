import {t} from '../utils/i18n';
import {connectivityService} from './connectivityService';
import {logger} from './logger';
import {offlineQueue} from './offlineQueue';

/**
 * Sends the saved requests when the app starts online, and each time that the
 * connection is back. `tell` gets the reply for the person. Returns a stop function.
 */
export function startOutboxSender(tell: (text: string) => void): () => void {
  let stopped = false;

  const send = async () => {
    try {
      for (const {action, response} of await offlineQueue.processQueue()) {
        if (stopped) continue;
        tell(
          action.status === 'completed'
            ? `${t('outbox.sent', 'Back online. I sent your request:')} ${response}`
            : t(
                'outbox.notSent',
                'I could not send your saved request. Open the Outbox to try again.',
              ),
        );
      }
    } catch (err) {
      logger.warn('outboxSender', 'Could not send the outbox', {err: String(err)});
    }
  };

  const unsubscribe = connectivityService.addListener(online => {
    if (online) send();
  });
  connectivityService.checkOnline().then(online => {
    if (online && !stopped) send();
  });

  return () => {
    stopped = true;
    unsubscribe();
  };
}
