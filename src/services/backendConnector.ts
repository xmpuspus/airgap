import {config, interpolate} from '../config/loader';
import {isGovernmentDomain} from './actionQueueTypes';
import {getAccessToken} from './authProvider';
import type {BundleManifest} from './bundleVerifier';

/** A gateway sends these when it lost the reply, so it does not know if the service did the work. */
const LOST_REPLY = new Set([502, 504, 524]);
/** offlineQueue.ts reads this name. It keeps the request and does not call it refused. */
const lostReply = (message: string) => Object.assign(new Error(message), {name: 'LostReplyError'});

export interface BalanceResponse {
  balance: string;
  data: string;
  promos: string;
}

export interface PlanChangeResponse {
  message: string;
  effectiveDate: string;
}

export interface TicketResponse {
  ticketId: string;
  message: string;
}

export interface OutageResponse {
  hasOutage: boolean;
  message: string;
}

export interface ActionResponse {
  message: string;
}

export interface RemoteModelManifest {
  version?: string;
  filename?: string;
  url?: string;
  sha256?: string;
  sizeBytes?: number;
  publishedAt?: string;
}

export interface BackendRequestOptions {
  idempotencyKey?: string;
  /** The person's own words, for a call whose fields the app cannot fill. */
  request?: string;
}

export interface BackendConnector {
  checkBalance(accountId: string, options?: BackendRequestOptions): Promise<BalanceResponse>;
  changePlan(
    accountId: string,
    planId: string,
    options?: BackendRequestOptions,
  ): Promise<PlanChangeResponse>;
  createTicket(description: string, options?: BackendRequestOptions): Promise<TicketResponse>;
  checkOutage(location?: string, options?: BackendRequestOptions): Promise<OutageResponse>;
  executeAction(
    actionType: string,
    params: Record<string, unknown>,
    options?: BackendRequestOptions,
  ): Promise<ActionResponse>;

  /** Optional: KB sync manifest. Reference BFF endpoint GET /api/v1/sync/kb */
  fetchKbManifest?(): Promise<KbManifest>;
  /** Optional: download the exact signed bytes referenced by a manifest. */
  fetchKbBytes?(manifest: KbManifest): Promise<Uint8Array>;
  /** Optional: read the current local-model release metadata. */
  fetchModelManifest?(): Promise<RemoteModelManifest>;
  /** Optional: audit telemetry POST /api/v1/telemetry */
  postTelemetry?(events: TelemetryEvent[]): Promise<void>;
}

export type KbManifest = BundleManifest;

export interface TelemetryEvent {
  timestamp: string;
  query: string;
  kbVersion?: string;
  retrievedDocIds: string[];
  answerHash: string;
  confidence: number;
  toolCalls?: string[];
  refusalReason?: string;
}

export class MockBackendConnector implements BackendConnector {
  async checkBalance(
    _accountId: string,
    _options?: BackendRequestOptions,
  ): Promise<BalanceResponse> {
    return {
      balance: 'PHP 127.50',
      data: '3.2GB (expires Apr 15)',
      promos: 'MegaSurf 299',
    };
  }

  async changePlan(
    _accountId: string,
    _planId: string,
    _options?: BackendRequestOptions,
  ): Promise<PlanChangeResponse> {
    return {
      message: 'Your plan change request was received.',
      effectiveDate: '',
    };
  }

  async createTicket(
    _description: string,
    _options?: BackendRequestOptions,
  ): Promise<TicketResponse> {
    return {
      ticketId: '',
      message:
        "I can help create a support ticket. Could you describe the issue you're experiencing?",
    };
  }

  async checkOutage(_location?: string, _options?: BackendRequestOptions): Promise<OutageResponse> {
    return {
      hasOutage: false,
      message:
        'No service outages are currently reported in your area. ' +
        "If you're still experiencing issues, I can help troubleshoot.",
    };
  }

  async executeAction(
    actionType: string,
    _params: Record<string, unknown>,
    _options?: BackendRequestOptions,
  ): Promise<ActionResponse> {
    const mockResponse = config.actions.find(action => action.id === actionType)?.mockResponse;
    return {
      message: mockResponse ? interpolate(mockResponse, config) : 'Your request was received.',
    };
  }
}

/**
 * Real REST backend connector. Pointed at a reference BFF implementation
 * (see server/README.md) but designed to talk to any backend that exposes
 * the same eight routes under /api/v1/.
 */
export class RestBackendConnector implements BackendConnector {
  private baseUrl: string;
  private audience: string;
  private timeoutMs: number;

  constructor(baseUrl: string, options: {audience?: string; timeoutMs?: number} = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.audience = options.audience ?? 'airgap-bff';
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private async authorizedFetch<T>(
    url: string,
    init: RequestInit,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    // The outbox waits for each call, so the limit covers all of it, from the
    // access token to the end of the reply.
    const tooLate = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(Object.assign(new Error('The service did not answer'), {name: 'TimeoutError'}));
      }, this.timeoutMs);
    });
    const send = async () => {
      const token = await getAccessToken(this.audience);
      if (controller.signal.aborted) return tooLate;
      const response = await fetch(url, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init.headers ?? {}),
        },
        signal: controller.signal,
      });
      return read(response);
    };
    try {
      return await Promise.race([send(), tooLate]);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    return this.authorizedFetch(url, init, async res => {
      if (!res.ok) {
        const message = `${init.method ?? 'GET'} ${path} -> HTTP ${res.status}`;
        throw LOST_REPLY.has(res.status) ? lostReply(message) : new Error(message);
      }
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error(`${path} returned non-JSON content-type: ${contentType}`);
      }
      const body: unknown = await res.json().catch((err: unknown) => {
        // The service did the work, and its reply is cut off.
        const isCut = (err as Error | null)?.name === 'SyntaxError';
        throw isCut ? lostReply(`${path} returned broken JSON`) : err;
      });
      // Code that reads null throws a TypeError, which the outbox takes for a lost call.
      if (!body || typeof body !== 'object') throw new Error(`${path} returned no JSON object`);
      return body as T;
    });
  }

  async checkBalance(accountId: string, options?: BackendRequestOptions): Promise<BalanceResponse> {
    return this.request<BalanceResponse>(
      `/api/v1/accounts/${encodeURIComponent(accountId)}/balance`,
      this.requestOptions(options),
    );
  }

  async changePlan(
    accountId: string,
    planId: string,
    options?: BackendRequestOptions,
  ): Promise<PlanChangeResponse> {
    return this.request<PlanChangeResponse>(
      `/api/v1/accounts/${encodeURIComponent(accountId)}/plan`,
      {
        method: 'POST',
        body: JSON.stringify({planId, request: options?.request}),
        ...this.requestOptions(options),
      },
    );
  }

  async createTicket(
    description: string,
    options?: BackendRequestOptions,
  ): Promise<TicketResponse> {
    return this.request<TicketResponse>(`/api/v1/tickets`, {
      method: 'POST',
      body: JSON.stringify({description}),
      ...this.requestOptions(options),
    });
  }

  async checkOutage(location?: string, options?: BackendRequestOptions): Promise<OutageResponse> {
    const path = location
      ? `/api/v1/outages?location=${encodeURIComponent(location)}`
      : `/api/v1/outages`;
    return this.request<OutageResponse>(path, this.requestOptions(options));
  }

  async executeAction(
    actionType: string,
    params: Record<string, unknown>,
    options?: BackendRequestOptions,
  ): Promise<ActionResponse> {
    return this.request<ActionResponse>(`/api/v1/actions/${encodeURIComponent(actionType)}`, {
      method: 'POST',
      body: JSON.stringify(params),
      ...this.requestOptions(options),
    });
  }

  private requestOptions(options?: BackendRequestOptions): RequestInit {
    return options?.idempotencyKey ? {headers: {'Idempotency-Key': options.idempotencyKey}} : {};
  }

  async fetchKbManifest(): Promise<KbManifest> {
    return this.request<KbManifest>(`/api/v1/sync/kb`);
  }

  async fetchKbBytes(manifest: KbManifest): Promise<Uint8Array> {
    const configuredOrigin = new URL(this.baseUrl).origin;
    const downloadUrl = new URL(manifest.url);
    if (downloadUrl.origin !== configuredOrigin) {
      throw new Error('bundle_url_origin_invalid');
    }
    return this.authorizedFetch(downloadUrl.toString(), {}, async response => {
      if (!response.ok) {
        throw new Error(`GET bundle -> HTTP ${response.status}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    });
  }

  async fetchModelManifest(): Promise<RemoteModelManifest> {
    return this.request<RemoteModelManifest>('/api/v1/sync/model');
  }

  async postTelemetry(events: TelemetryEvent[]): Promise<void> {
    if (events.length === 0) return;
    await this.request<{accepted: number}>(`/api/v1/telemetry`, {
      method: 'POST',
      body: JSON.stringify({events}),
    });
  }
}

// No agency backend exists for this example. This connector never returns a
// receipt or touches a provider, including callers outside the orchestrator.
const agencyUnavailable = async (): Promise<never> => {
  throw new Error('no_agency_integration');
};
const unavailableAgency: BackendConnector = {
  checkBalance: agencyUnavailable,
  changePlan: agencyUnavailable,
  createTicket: agencyUnavailable,
  checkOutage: agencyUnavailable,
  executeAction: agencyUnavailable,
};

function buildConnectorFromConfig(): BackendConnector {
  const backend = config.backend;
  if (backend?.type !== 'rest') return new MockBackendConnector();
  // A silent fallback to the mock would show fictional data as real account data.
  if (!backend.baseUrl) {
    throw new Error('backend.baseUrl is required when backend.type is "rest"');
  }
  return new RestBackendConnector(backend.baseUrl, {audience: backend.auth?.audience});
}

let connector: BackendConnector = buildConnectorFromConfig();

export function getBackendConnector(): BackendConnector {
  if (isGovernmentDomain()) return unavailableAgency;
  return connector;
}

// Integrators install their production connector here.
export function setBackendConnector(newConnector: BackendConnector): void {
  connector = newConnector;
}
