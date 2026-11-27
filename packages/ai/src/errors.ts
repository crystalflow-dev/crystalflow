/**
 * Provider-neutral failure categories.
 */
export type LLMErrorCode =
  | 'rate_limit'
  | 'server'
  | 'timeout'
  | 'connection'
  | 'auth'
  | 'bad_request'
  | 'unknown';

const LLM_ERROR_CODES: ReadonlySet<string> = new Set<LLMErrorCode>([
  'rate_limit',
  'server',
  'timeout',
  'connection',
  'auth',
  'bad_request',
  'unknown',
]);

/**
 * JSON shape of an {@link LLMError}, used on the wire between
 * `ProxyLLMProvider` and `createLLMHandler`.
 */
export interface SerializedLLMError {
  code: LLMErrorCode;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
}

/**
 * A failed LLM call. `retryable` tells the caller whether trying again can help.
 */
export class LLMError extends Error {
  public readonly code: LLMErrorCode;
  public readonly retryable: boolean;
  /** HTTP status from the provider, when there was one */
  public readonly status?: number;
  /** How long the provider asked us to wait before retrying */
  public readonly retryAfterMs?: number;
  public readonly cause?: unknown;

  constructor(
    code: LLMErrorCode,
    message: string,
    options: {
      retryable: boolean;
      status?: number;
      retryAfterMs?: number;
      cause?: unknown;
    }
  ) {
    super(message);
    this.name = 'LLMError';
    this.code = code;
    this.retryable = options.retryable;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
    this.cause = options.cause;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  /**
   * Wire format. Leaves out `status` and `cause`: the status travels as the
   * HTTP status, and the cause may hold provider details that must not reach the browser.
   */
  toJSON(): SerializedLLMError {
    const json: SerializedLLMError = {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
    };
    if (this.retryAfterMs !== undefined) {
      json.retryAfterMs = this.retryAfterMs;
    }
    return json;
  }

  /**
   * Rebuild an error from its wire format. Anything malformed becomes a
   * non-retryable `unknown` error, since the body comes from the network.
   */
  static fromJSON(body: unknown, status?: number): LLMError {
    if (!isRecord(body) || typeof body.message !== 'string') {
      return new LLMError('unknown', 'LLM request failed', { retryable: false, status });
    }

    const code: LLMErrorCode =
      typeof body.code === 'string' && LLM_ERROR_CODES.has(body.code)
        ? (body.code as LLMErrorCode)
        : 'unknown';
    const retryAfterMs =
      typeof body.retryAfterMs === 'number' && body.retryAfterMs >= 0
        ? body.retryAfterMs
        : undefined;

    return new LLMError(code, body.message, {
      retryable: body.retryable === true,
      status,
      retryAfterMs,
    });
  }
}

/**
 * True for errors raised because a request was aborted: the standard
 * `AbortError` from `fetch` / `AbortController`, and the Anthropic SDK's
 * `APIUserAbortError`.
 */
export function isAbortError(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }
  return error.name === 'AbortError' || error.name === 'APIUserAbortError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
