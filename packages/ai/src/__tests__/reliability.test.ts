import { abortableSleep, computeBackoff, createAttemptSignal } from '../utils/reliability';

describe('reliability utilities', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('computeBackoff', () => {
    it('doubles the base delay for each attempt', () => {
      expect(computeBackoff(0, 1000)).toBe(1000);
      expect(computeBackoff(1, 1000)).toBe(2000);
      expect(computeBackoff(2, 1000)).toBe(4000);
    });

    it('caps the delay at 30 seconds', () => {
      expect(computeBackoff(10, 1000)).toBe(30000);
    });

    it('uses retryAfterMs instead of the exponential delay when given', () => {
      expect(computeBackoff(1, 1000, 5000)).toBe(5000);
    });

    it('caps retryAfterMs at 30 seconds', () => {
      expect(computeBackoff(0, 1000, 120000)).toBe(30000);
    });
  });

  describe('createAttemptSignal', () => {
    it('aborts after the timeout and reports timedOut', () => {
      const parent = new AbortController();
      const attempt = createAttemptSignal(parent.signal, 100);

      jest.advanceTimersByTime(99);
      expect(attempt.signal.aborted).toBe(false);

      jest.advanceTimersByTime(1);
      expect(attempt.signal.aborted).toBe(true);
      expect(attempt.timedOut()).toBe(true);
    });

    it('aborts when the parent aborts, without reporting timedOut', () => {
      const parent = new AbortController();
      const attempt = createAttemptSignal(parent.signal, 100);

      jest.advanceTimersByTime(50);
      parent.abort();

      expect(attempt.signal.aborted).toBe(true);
      expect(attempt.timedOut()).toBe(false);
    });

    it('aborts immediately when the parent is already aborted', () => {
      const parent = new AbortController();
      parent.abort();

      const attempt = createAttemptSignal(parent.signal, 100);

      expect(attempt.signal.aborted).toBe(true);
      expect(attempt.timedOut()).toBe(false);
    });

    it('never aborts on its own when timeoutMs is 0, but still follows the parent', () => {
      const parent = new AbortController();
      const attempt = createAttemptSignal(parent.signal, 0);

      jest.advanceTimersByTime(60 * 60 * 1000);
      expect(attempt.signal.aborted).toBe(false);

      parent.abort();
      expect(attempt.signal.aborted).toBe(true);
      expect(attempt.timedOut()).toBe(false);
    });

    it('works without a parent signal', () => {
      const attempt = createAttemptSignal(undefined, 100);

      jest.advanceTimersByTime(100);

      expect(attempt.signal.aborted).toBe(true);
      expect(attempt.timedOut()).toBe(true);
    });

    it('dispose() clears the timer and detaches from the parent', () => {
      const parent = new AbortController();
      const attempt = createAttemptSignal(parent.signal, 100);

      attempt.dispose();
      expect(jest.getTimerCount()).toBe(0);

      jest.advanceTimersByTime(200);
      parent.abort();

      expect(attempt.signal.aborted).toBe(false);
      expect(attempt.timedOut()).toBe(false);
    });
  });

  describe('abortableSleep', () => {
    it('resolves after the given delay', async () => {
      const controller = new AbortController();
      const onResolve = jest.fn();

      const sleep = abortableSleep(1000, controller.signal).then(onResolve);

      await jest.advanceTimersByTimeAsync(999);
      expect(onResolve).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(1);
      await sleep;
      expect(onResolve).toHaveBeenCalledTimes(1);
    });

    it('rejects with an AbortError when the signal aborts, and clears its timer', async () => {
      const controller = new AbortController();

      const sleep = abortableSleep(1000, controller.signal);
      const assertion = expect(sleep).rejects.toMatchObject({ name: 'AbortError' });

      await jest.advanceTimersByTimeAsync(300);
      controller.abort();

      await assertion;
      expect(jest.getTimerCount()).toBe(0);
    });

    it('rejects immediately when the signal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(abortableSleep(1000, controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
