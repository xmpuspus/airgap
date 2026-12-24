/**
 * Config Validation
 *
 * Non-fatal validation of airgap.config.json at startup.
 * Logs warnings but never throws — the app should still work
 * with partial config.
 */

import type {AirgapConfig} from './loader';
import {logger} from '../services/logger';
import type {InferenceProviderId} from '../services/inference/types';

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const URL_PATTERN = /^https?:\/\/.+/;
const ALLOWED_PROVIDERS = ['llama.cpp'];
const ALLOWED_INFERENCE_PROVIDERS: ReadonlyArray<InferenceProviderId> = [
  'apple-foundation-models',
  'android-aicore',
  'llama-rn',
  'cloud',
  'demo',
];

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function isHexColor(val: unknown): boolean {
  return typeof val === 'string' && HEX_COLOR.test(val);
}

function isValidUrl(val: unknown): boolean {
  return typeof val === 'string' && URL_PATTERN.test(val);
}

// The round trip rejects a date such as 2026-02-31, which Date would roll over.
function isCalendarDate(val: unknown): boolean {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const time = Date.parse(val);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === val;
}

export function validateConfig(cfg: AirgapConfig): {valid: boolean; errors: string[]} {
  const errors: string[] = [];

  if (!isNonEmptyString(cfg.brand?.name)) {
    errors.push('brand.name must be a non-empty string');
  }
  if (!isNonEmptyString(cfg.brand?.botName)) {
    errors.push('brand.botName must be a non-empty string');
  }
  if (!isNonEmptyString(cfg.brand?.hotline)) {
    errors.push('brand.hotline must be a non-empty string');
  }

  if (!isHexColor(cfg.theme?.primary)) {
    errors.push(`theme.primary must be a valid hex color, got "${cfg.theme?.primary}"`);
  }
  if (!isHexColor(cfg.theme?.secondary)) {
    errors.push(`theme.secondary must be a valid hex color, got "${cfg.theme?.secondary}"`);
  }
  if (!isHexColor(cfg.theme?.background)) {
    errors.push(`theme.background must be a valid hex color, got "${cfg.theme?.background}"`);
  }

  if (!isValidUrl(cfg.model?.url)) {
    errors.push(`model.url must be a valid URL, got "${cfg.model?.url}"`);
  }
  if (!ALLOWED_PROVIDERS.includes(cfg.model?.provider)) {
    errors.push(
      `model.provider must be one of [${ALLOWED_PROVIDERS.join(', ')}], got "${
        cfg.model?.provider
      }"`,
    );
  }

  if (
    !Array.isArray(cfg.actions) ||
    (cfg.actions.length === 0 && cfg.llm?.supportDomain !== 'government')
  ) {
    errors.push('actions must be a non-empty array');
  }
  // With one id for a lookup and a change, the change would go out without a yes.
  const ids = Array.isArray(cfg.actions) ? cfg.actions.map(({id}) => id) : [];
  for (const id of new Set(ids.filter((other, i) => ids.indexOf(other) < i))) {
    errors.push(`actions has two entries with the id "${id}"`);
  }

  if (!isNonEmptyString(cfg.prompts?.system)) {
    errors.push('prompts.system must be a non-empty string');
  }
  if (!isNonEmptyString(cfg.prompts?.welcome)) {
    errors.push('prompts.welcome must be a non-empty string');
  }
  if (!isNonEmptyString(cfg.prompts?.fallback)) {
    errors.push('prompts.fallback must be a non-empty string');
  }

  const dm = cfg.theme?.darkMode;
  if (dm !== undefined && dm !== true && dm !== false && dm !== 'auto') {
    errors.push(`theme.darkMode must be true, false, or "auto", got "${dm}"`);
  }

  if (cfg.theme?.font !== undefined && typeof cfg.theme.font !== 'string') {
    errors.push('theme.font must be a string');
  }

  if (cfg.theme?.darkTheme) {
    for (const [key, val] of Object.entries(cfg.theme.darkTheme)) {
      if (typeof val === 'string' && key !== 'font' && key !== 'darkMode' && !isHexColor(val)) {
        errors.push(`theme.darkTheme.${key} must be a valid hex color, got "${val}"`);
      }
    }
  }

  if (cfg.privacy) {
    if (cfg.privacy.dataRetentionDays !== undefined) {
      if (!Number.isInteger(cfg.privacy.dataRetentionDays) || cfg.privacy.dataRetentionDays < 1) {
        errors.push('privacy.dataRetentionDays must be a positive integer');
      }
    }
    if (cfg.privacy.privacyPolicyUrl !== undefined && !isValidUrl(cfg.privacy.privacyPolicyUrl)) {
      errors.push(
        `privacy.privacyPolicyUrl must be a valid URL, got "${cfg.privacy.privacyPolicyUrl}"`,
      );
    }
  }

  if (cfg.auth?.enabled && cfg.auth.type) {
    const validTypes = ['pin', 'biometric', 'both'];
    if (!validTypes.includes(cfg.auth.type)) {
      errors.push(`auth.type must be one of [${validTypes.join(', ')}], got "${cfg.auth.type}"`);
    }
  }

  if (cfg.backend?.type === 'rest') {
    if (!/^https:\/\/.+/.test(cfg.backend.baseUrl ?? '')) {
      errors.push('backend.baseUrl must be an HTTPS URL for a REST backend');
    }
    if (cfg.backend.auth?.type !== 'provider') {
      errors.push('backend.auth.type must be "provider" for a REST backend');
    }
    const publicKeys = cfg.backend.sync?.publicKeys;
    if (!publicKeys || Object.keys(publicKeys).length === 0) {
      errors.push('backend.sync.publicKeys must contain at least one pinned key');
    } else {
      for (const [keyId, publicKey] of Object.entries(publicKeys)) {
        if (!/^[a-f0-9]{16}$/.test(keyId) || !/^[A-Za-z0-9+/]{43}=$/.test(publicKey)) {
          errors.push(`backend.sync.publicKeys.${keyId} must be a raw Ed25519 key in base64`);
        }
      }
    }
  }
  if (
    !(cfg.llm?.supportDomain === 'government' && cfg.backend === undefined) &&
    !['mock', 'rest'].includes(cfg.backend?.type ?? '')
  ) {
    errors.push('backend.type must be one of [mock, rest]');
  }
  if (
    cfg.queue?.maxRetries !== undefined &&
    (!Number.isInteger(cfg.queue.maxRetries) ||
      cfg.queue.maxRetries < 1 ||
      cfg.queue.maxRetries > 10)
  ) {
    errors.push('queue.maxRetries must be an integer from 1 through 10');
  }

  const cloud = cfg.llm?.cloud;
  if (cloud?.endpoint && !/^https:\/\/.+/.test(cloud.endpoint)) {
    errors.push('llm.cloud.endpoint must be an HTTPS URL');
  }
  if (cloud?.enabled && !cloud.endpoint && !(cfg.backend?.type === 'rest' && cfg.backend.baseUrl)) {
    errors.push('llm.cloud needs an endpoint or backend.baseUrl');
  }

  const providers = cfg.llm?.providers;
  if (providers) {
    const seen = new Set<string>();
    if (!providers.some(provider => provider.enabled)) {
      errors.push('llm.providers must contain at least one enabled provider');
    }
    providers.forEach((provider, index) => {
      if (!ALLOWED_INFERENCE_PROVIDERS.includes(provider.id)) {
        errors.push(`llm.providers[${index}].id is not supported`);
      }
      if (seen.has(provider.id)) {
        errors.push(`llm.providers contains duplicate provider ${provider.id}`);
      }
      seen.add(provider.id);
      if (!Number.isInteger(provider.priority) || provider.priority < 0) {
        errors.push(`llm.providers[${index}].priority must be a non-negative integer`);
      }
      if (
        (provider.id === 'apple-foundation-models' && provider.platform === 'android') ||
        (provider.id === 'android-aicore' && provider.platform === 'ios')
      ) {
        errors.push(`llm.providers[${index}] restricts ${provider.id} to the wrong platform`);
      }
    });
  }

  const style = cfg.llm?.answerStyle;
  if (style !== undefined && style !== 'records' && style !== 'reworded') {
    errors.push(`llm.answerStyle must be "records" or "reworded", got "${style}"`);
  }

  const searchModel = cfg.knowledge?.search?.model;
  if (searchModel) {
    const at = 'knowledge.search.model';
    if (!/^https:\/\/.+/.test(searchModel.url ?? '')) errors.push(`${at}.url must be an HTTPS URL`);
    if (!/^[\w.-]+$/.test(searchModel.filename ?? '')) {
      errors.push(`${at}.filename must be a file name`);
    }
    if (!/^[a-f0-9]{64}$/.test(searchModel.sha256 ?? '')) {
      errors.push(`${at}.sha256 must be 64 hex characters`);
    }
    for (const field of ['queryPrompt', 'recordPrompt'] as const) {
      if (!searchModel[field]?.includes('{text}')) {
        errors.push(`${at}.${field} must contain {text}`);
      }
    }
    if (!(searchModel.minScore >= 0 && searchModel.minScore <= 1)) {
      errors.push(`${at}.minScore must be from 0 to 1`);
    }
  }

  const demoDate = cfg.knowledge?.demoRecordsDate;
  if (demoDate !== undefined && !isCalendarDate(demoDate)) {
    errors.push(`knowledge.demoRecordsDate must be a YYYY-MM-DD date, got "${demoDate}"`);
  }

  if (cfg.i18n?.strings) {
    for (const [key, val] of Object.entries(cfg.i18n.strings)) {
      if (typeof val !== 'string') {
        errors.push(`i18n.strings.${key} must be a string`);
      }
    }
  }

  return {valid: errors.length === 0, errors};
}

/**
 * Run validation and log any issues. Called by loader.ts at startup.
 */
export function validateAndLog(cfg: AirgapConfig): void {
  const {valid, errors} = validateConfig(cfg);
  if (!valid) {
    for (const err of errors) {
      logger.warn('config', `Validation: ${err}`);
    }
  }
}
