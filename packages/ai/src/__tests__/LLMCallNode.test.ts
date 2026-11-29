import { Executor, NodeExecutionError, Workflow } from '@crystalflow/core';
import {
  CancellationReason,
  ExecutionOptions,
  ExecutionResult,
  ExecutionStatus,
} from '@crystalflow/types';
import { LLMCallNode } from '../nodes/LLMCallNode';
import { LLMError } from '../errors';
import type { LLMCallOptions, LLMProvider, LLMRequest, LLMResponse } from '../provider/LLMProvider';

const RESPONSE: LLMResponse = {
  text: 'hello back',
  stopReason: 'end_turn',
  model: 'claude-opus-5-5',
  usage: { inputTokens: 3, outputTokens: 2 },
};

type CompleteFn = (request: LLMRequest, options?: LLMCallOptions) => Promise<LLMResponse>;

function fakeProvider(impl: CompleteFn = async () => RESPONSE) {
  return { complete: jest.fn(impl) } satisfies LLMProvider;
}

function abortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

function hangUntilAborted(_request: LLMRequest, options?: LLMCallOptions): Promise<LLMResponse> {
  return new Promise((_resolve, reject) => {
    const signal = options?.signal;
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    signal?.addEventListener('abort', () => reject(abortError()), { once: true });
  });
}

function retryable(message = 'overloaded', retryAfterMs?: number): LLMError {
  return new LLMError('server', message, { retryable: true, status: 529, retryAfterMs });
}

function buildWorkflow(data: Record<string, unknown>): Workflow {
  const workflow = new Workflow('wf-llm', 'LLM');
  workflow.addNode('ai.llm-call', { id: 'llm', data });
  return workflow;
}

function run(
  provider: LLMProvider | undefined,
  data: Record<string, unknown> = { prompt: 'hi' },
  options: ExecutionOptions = {},
  executor: Executor = new Executor()
): Promise<ExecutionResult> {
  const services = provider ? { llm: provider } : undefined;
  return executor.execute(buildWorkflow(data), { services, ...options });
}

function outputsOf(result: ExecutionResult): Record<string, unknown> {
  return result.nodeResults.get('llm')?.outputs ?? {};
}

function causeOf(result: ExecutionResult): unknown {
  return (result.error as NodeExecutionError | undefined)?.cause;
}

function activeExecutionId(executor: Executor): string {
  return Array.from(executor['_activeExecutions'].keys())[0] as string;
}

function calledOnce(provider: ReturnType<typeof fakeProvider>): Promise<void> {
  return new Promise((resolve) => {
    const original = provider.complete.getMockImplementation() as CompleteFn;
    provider.complete.mockImplementation((request, options) => {
      resolve();
      return original(request, options);
    });
  });
}

describe('LLMCallNode', () => {
  describe('definition', () => {
    const node = new LLMCallNode('def');

    it('is registered as ai.llm-call in the AI category', () => {
      expect(node.getMetadata().type).toBe('ai.llm-call');
      expect(node.getMetadata().category).toBe('AI');
    });

    it('has a required prompt input and an optional system input', () => {
      const inputs = Object.fromEntries(node.getInputs().map((input) => [input.id, input]));

      expect(inputs.prompt).toMatchObject({ type: 'string', required: true });
      expect(inputs.system).toMatchObject({ type: 'string' });
      expect(inputs.system.required).toBeFalsy();
    });

    it('outputs text, stopReason, usage and attempts', () => {
      expect(node.getOutputs().map((output) => output.id)).toEqual(
        expect.arrayContaining(['text', 'stopReason', 'usage', 'attempts'])
      );
    });

    it('declares properties with the documented defaults', () => {
      const defaults = Object.fromEntries(
        node.getProperties().map((property) => [property.id, property.defaultValue])
      );

      expect(defaults).toEqual({
        model: 'claude-opus-5-5',
        maxTokens: 64000,
        effort: 'medium',
        timeoutMs: 0,
        maxRetries: 2,
        retryDelayMs: 1000,
        service: 'llm',
        promptCaching: 'off',
        stopSequences: [],
      });
    });
  });

  describe('a successful call', () => {
    it('sends the prompt and settings to the provider and exposes the response', async () => {
      const provider = fakeProvider();

      const result = await run(provider);

      expect(result.status).toBe(ExecutionStatus.Success);
      expect(provider.complete).toHaveBeenCalledTimes(1);
      expect(provider.complete.mock.calls[0][0]).toEqual({
        prompt: 'hi',
        model: 'claude-opus-5-5',
        maxTokens: 64000,
        effort: 'medium',
      });
      expect(outputsOf(result)).toMatchObject({
        text: 'hello back',
        stopReason: 'end_turn',
        usage: { inputTokens: 3, outputTokens: 2 },
        attempts: 1,
      });
    });

    it('passes a signal to the provider', async () => {
      const provider = fakeProvider();

      await run(provider);

      expect(provider.complete.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    });

    it('passes the system prompt when it is set', async () => {
      const provider = fakeProvider();

      await run(provider, { prompt: 'hi', system: 'be brief' });

      expect(provider.complete.mock.calls[0][0].system).toBe('be brief');
    });

    it('omits the system prompt when it is not set', async () => {
      const provider = fakeProvider();

      await run(provider);

      expect(provider.complete.mock.calls[0][0]).not.toHaveProperty('system');
    });

    it('requests prompt caching with the chosen TTL', async () => {
      const provider = fakeProvider();

      await run(provider, { prompt: 'hi', promptCaching: '1h' });

      expect(provider.complete.mock.calls[0][0].cache).toBe('1h');
    });

    it('omits caching when promptCaching is off', async () => {
      const provider = fakeProvider();

      await run(provider, { prompt: 'hi', promptCaching: 'off' });

      expect(provider.complete.mock.calls[0][0]).not.toHaveProperty('cache');
    });

    it('passes stop sequences when set', async () => {
      const provider = fakeProvider();

      await run(provider, { prompt: 'hi', stopSequences: ['END'] });

      expect(provider.complete.mock.calls[0][0].stopSequences).toEqual(['END']);
    });

    it('omits stop sequences when the list is empty', async () => {
      const provider = fakeProvider();

      await run(provider, { prompt: 'hi', stopSequences: [] });

      expect(provider.complete.mock.calls[0][0]).not.toHaveProperty('stopSequences');
    });

    it('exposes cache and reasoning token counts in the usage output', async () => {
      const usage = {
        inputTokens: 3,
        outputTokens: 40,
        cacheReadInputTokens: 900,
        cacheCreationInputTokens: 0,
        thinkingTokens: 30,
      };
      const provider = fakeProvider(async () => ({ ...RESPONSE, usage }));

      const result = await run(provider);

      expect(outputsOf(result).usage).toEqual(usage);
    });

    it('uses the provider registered under the configured service name', async () => {
      const claude = fakeProvider();

      const result = await new Executor().execute(
        buildWorkflow({ prompt: 'hi', service: 'claude' }),
        { services: { claude } }
      );

      expect(result.status).toBe(ExecutionStatus.Success);
      expect(claude.complete).toHaveBeenCalledTimes(1);
    });

    it('treats a refusal as a normal output, not a failure', async () => {
      const provider = fakeProvider(async () => ({ ...RESPONSE, text: '', stopReason: 'refusal' }));

      const result = await run(provider);

      expect(result.status).toBe(ExecutionStatus.Success);
      expect(outputsOf(result)).toMatchObject({ text: '', stopReason: 'refusal' });
    });
  });

  describe('validation', () => {
    it('fails when no provider is registered under the service name', async () => {
      const result = await run(undefined);

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(result.error?.message).toContain("No LLM provider registered under service 'llm'");
    });

    it('fails before calling the provider when the prompt is missing', async () => {
      const provider = fakeProvider();

      const result = await run(provider, {});

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(result.error?.message).toContain("Required input 'Prompt' is missing");
      expect(provider.complete).not.toHaveBeenCalled();
    });

    it('fails before calling the provider when the prompt is an empty string', async () => {
      const provider = fakeProvider();

      const result = await run(provider, { prompt: '' });

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(result.error?.message).toContain("LLMCallNode requires a non-empty 'prompt' input");
      expect(provider.complete).not.toHaveBeenCalled();
    });
  });

  describe('retries', () => {
    it('retries retryable errors and succeeds on a later attempt', async () => {
      const provider = fakeProvider();
      provider.complete
        .mockRejectedValueOnce(retryable())
        .mockRejectedValueOnce(retryable())
        .mockResolvedValueOnce(RESPONSE);

      const result = await run(provider, { prompt: 'hi', retryDelayMs: 1 });

      expect(result.status).toBe(ExecutionStatus.Success);
      expect(provider.complete).toHaveBeenCalledTimes(3);
      expect(outputsOf(result).attempts).toBe(3);
    });

    it('fails with the last error once retries are exhausted', async () => {
      const last = retryable('third failure');
      const provider = fakeProvider();
      provider.complete
        .mockRejectedValueOnce(retryable('first failure'))
        .mockRejectedValueOnce(retryable('second failure'))
        .mockRejectedValueOnce(last);

      const result = await run(provider, { prompt: 'hi', retryDelayMs: 1, maxRetries: 2 });

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(provider.complete).toHaveBeenCalledTimes(3);
      expect(result.error).toBeInstanceOf(NodeExecutionError);
      expect(causeOf(result)).toBe(last);
    });

    it('does not retry a non-retryable error', async () => {
      const provider = fakeProvider(async () => {
        throw new LLMError('auth', 'invalid key', { retryable: false, status: 401 });
      });

      const result = await run(provider, { prompt: 'hi', retryDelayMs: 1 });

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(provider.complete).toHaveBeenCalledTimes(1);
      expect(causeOf(result)).toMatchObject({ code: 'auth', retryable: false });
    });

    it('treats an unknown error as non-retryable', async () => {
      const provider = fakeProvider(async () => {
        throw new TypeError('boom');
      });

      const result = await run(provider, { prompt: 'hi', retryDelayMs: 1 });

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(provider.complete).toHaveBeenCalledTimes(1);
      expect(causeOf(result)).toMatchObject({ code: 'unknown', retryable: false });
    });

    it('makes a single attempt when maxRetries is 0', async () => {
      const provider = fakeProvider(async () => {
        throw retryable();
      });

      const result = await run(provider, { prompt: 'hi', retryDelayMs: 1, maxRetries: 0 });

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(provider.complete).toHaveBeenCalledTimes(1);
    });

    it('waits retryAfterMs from the error instead of retryDelayMs', async () => {
      const provider = fakeProvider();
      provider.complete
        .mockRejectedValueOnce(retryable('slow down', 20))
        .mockResolvedValueOnce(RESPONSE);
      const startedAt = Date.now();

      const result = await run(provider, { prompt: 'hi', retryDelayMs: 5000 });

      expect(result.status).toBe(ExecutionStatus.Success);
      expect(provider.complete).toHaveBeenCalledTimes(2);
      expect(Date.now() - startedAt).toBeLessThan(1000);
    });
  });

  describe('per-call timeout', () => {
    it('fails the node with a timeout error and does not cancel the run', async () => {
      const provider = fakeProvider(hangUntilAborted);

      const result = await run(provider, { prompt: 'hi', timeoutMs: 50, maxRetries: 0 });

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(result.cancellationReason).toBeUndefined();
      expect(causeOf(result)).toBeInstanceOf(LLMError);
      expect(causeOf(result)).toMatchObject({ code: 'timeout', retryable: false });
    });

    it('does not retry a timed-out call', async () => {
      const provider = fakeProvider(hangUntilAborted);

      const result = await run(provider, { prompt: 'hi', timeoutMs: 50, maxRetries: 2 });

      expect(result.status).toBe(ExecutionStatus.Failed);
      expect(provider.complete).toHaveBeenCalledTimes(1);
    });

    it('applies no per-call limit when timeoutMs is 0', async () => {
      const provider = fakeProvider(
        () => new Promise((resolve) => setTimeout(() => resolve(RESPONSE), 100))
      );

      const result = await run(provider, { prompt: 'hi', timeoutMs: 0 });

      expect(result.status).toBe(ExecutionStatus.Success);
    });
  });

  describe('cancellation', () => {
    it('ends the run Cancelled when the user cancels mid-call', async () => {
      const executor = new Executor();
      const provider = fakeProvider(hangUntilAborted);
      const started = calledOnce(provider);

      const running = run(provider, { prompt: 'hi' }, {}, executor);
      await started;
      executor.cancel(activeExecutionId(executor), CancellationReason.UserCancelled);
      const result = await running;

      expect(result.status).toBe(ExecutionStatus.Cancelled);
      expect(result.cancellationReason).toBe(CancellationReason.UserCancelled);
    });

    it('ends the run Cancelled when the run timeout fires mid-call', async () => {
      const provider = fakeProvider(hangUntilAborted);

      const result = await run(provider, { prompt: 'hi', timeoutMs: 0 }, { timeout: 50 });

      expect(result.status).toBe(ExecutionStatus.Cancelled);
      expect(result.cancellationReason).toBe(CancellationReason.Timeout);
    });

    it('stops waiting between retries when the run is cancelled', async () => {
      const executor = new Executor();
      const provider = fakeProvider(async () => {
        throw retryable();
      });
      const started = calledOnce(provider);
      const startedAt = Date.now();

      const running = run(provider, { prompt: 'hi', retryDelayMs: 10000 }, {}, executor);
      await started;
      await new Promise((resolve) => setTimeout(resolve, 20));
      executor.cancel(activeExecutionId(executor), CancellationReason.UserCancelled);
      const result = await running;

      expect(result.status).toBe(ExecutionStatus.Cancelled);
      expect(provider.complete).toHaveBeenCalledTimes(1);
      expect(Date.now() - startedAt).toBeLessThan(2000);
    });
  });
});
