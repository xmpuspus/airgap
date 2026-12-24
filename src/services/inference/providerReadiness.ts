import type {
  InferenceCapabilities,
  InferenceMode,
  InferencePlatform,
  InferenceProvider,
  ProviderPolicyEntry,
} from './types';
import {meetsMinimumOsVersion} from './providerResolver';
import {logger} from '../logger';

function unavailableCapabilities(
  entry: ProviderPolicyEntry,
  platform: InferencePlatform,
): InferenceCapabilities {
  return {
    providerId: entry.id,
    state: entry.enabled ? 'unavailable' : 'disabled',
    locality: entry.id === 'cloud' ? 'cloud' : 'local',
    supportsStreaming: entry.id !== 'demo',
    supportsCancellation: entry.id !== 'demo',
    platform: entry.platform === 'all' || !entry.platform ? platform : entry.platform,
    reason: entry.enabled ? 'model_not_ready' : 'provider_disabled',
  };
}

export function selectProviderEntriesForMode(
  mode: InferenceMode,
  entries: readonly ProviderPolicyEntry[],
): ProviderPolicyEntry[] {
  if (mode !== 'demo') return [...entries];
  // Document answers are part of the app, so a config can leave this entry out.
  const documentAnswers = entries.filter(entry => entry.id === 'demo');
  return documentAnswers.length > 0 ? documentAnswers : [{id: 'demo', enabled: true, priority: 0}];
}

export async function readConfiguredProviderCapabilities(
  platform: InferencePlatform,
  providers: readonly InferenceProvider[],
  entries: readonly ProviderPolicyEntry[],
): Promise<InferenceCapabilities[]> {
  const providersById = new Map(providers.map(provider => [provider.id, provider]));
  const orderedEntries = [...entries]
    .filter(entry => !entry.platform || entry.platform === 'all' || entry.platform === platform)
    .sort((left, right) => left.priority - right.priority);

  return Promise.all(
    orderedEntries.map(async entry => {
      if (!entry.enabled) return unavailableCapabilities(entry, platform);
      const provider = providersById.get(entry.id);
      if (!provider) return unavailableCapabilities(entry, platform);
      try {
        const capabilities = await provider.getCapabilities();
        if (!meetsMinimumOsVersion(capabilities.osVersion, entry.minimumOsVersion)) {
          return {...capabilities, state: 'unavailable', reason: 'unsupported_os'};
        }
        if (capabilities.state === 'downloadable' && entry.allowModelDownload === false) {
          return {...capabilities, state: 'unavailable', reason: 'provider_disabled'};
        }
        return capabilities;
      } catch (error) {
        logger.error('providerReadiness', 'capability read failed', {
          providerId: entry.id,
          error: error instanceof Error ? error.message : String(error),
        });
        return unavailableCapabilities(entry, platform);
      }
    }),
  );
}
