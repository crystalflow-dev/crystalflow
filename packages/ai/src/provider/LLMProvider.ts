/**
 * How much reasoning the model spends before answering.
 * Higher levels are slower and cost more output tokens.
 */
export type LLMEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/**
 * How long a cached prompt prefix stays reusable.
 */
export type LLMCacheTtl = '5m' | '1h';

/**
 * A single provider-neutral completion request.
 */
export interface LLMRequest {
  model: string;
  prompt: string;
  /** System prompt; omitted from the request when not set */
  system?: string;
  maxTokens: number;
  effort: LLMEffort;
  /**
   * Enables prompt caching for this request. Repeated calls that share the same
   * prefix (e.g. one system prompt across loop iterations) read it from the cache
   * at a fraction of the input price. Omitted when caching is off.
   */
  cache?: LLMCacheTtl;
  /** Strings that end generation when the model writes them; omitted when empty */
  stopSequences?: string[];
}

/**
 * Token counts reported by the provider for one call.
 * The optional counts are set only when the provider reports them.
 */
export interface LLMUsage {
  /** Input tokens billed at the normal rate (cached tokens are counted separately) */
  inputTokens: number;
  /** All generated tokens, including reasoning */
  outputTokens: number;
  /** Input tokens read from the prompt cache */
  cacheReadInputTokens?: number;
  /** Input tokens written to the prompt cache */
  cacheCreationInputTokens?: number;
  /** The part of `outputTokens` spent on internal reasoning */
  thinkingTokens?: number;
}

/**
 * The result of a completed call.
 */
export interface LLMResponse {
  text: string;
  /**
   * Why the model stopped, as reported by the provider, e.g. `end_turn`,
   * `max_tokens` or `refusal`. A refusal is a normal response, not an error.
   */
  stopReason: string;
  /** The model that actually answered, which can differ from the requested one */
  model: string;
  usage: LLMUsage;
}

/**
 * Per-call options.
 */
export interface LLMCallOptions {
  /** Aborts the in-flight request when the run is cancelled or the call times out */
  signal?: AbortSignal;
}

/**
 * Anything that can send an {@link LLMRequest} to a model.
 *
 * Implementations must:
 * - pass `options.signal` to their transport so the request stops when it aborts;
 * - re-throw abort errors unchanged, so the caller can tell cancellation from failure;
 * - throw {@link LLMError} for every other failure, with `retryable` set correctly.
 *
 * Implementations must not retry on their own: retries belong to the caller.
 */
export interface LLMProvider {
  complete(request: LLMRequest, options?: LLMCallOptions): Promise<LLMResponse>;
}
