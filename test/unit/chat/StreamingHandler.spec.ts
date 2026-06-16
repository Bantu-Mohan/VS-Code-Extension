import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StreamingHandler } from '../../../src/chat/StreamingHandler';

describe('StreamingHandler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should buffer and batch chunks at intervals', () => {
    const onChunk = vi.fn();
    const onComplete = vi.fn();
    const onError = vi.fn();

    const handler = new StreamingHandler(onChunk, onComplete, onError);

    handler.handleChunk({ delta: 'Hello', done: false });
    handler.handleChunk({ delta: ' ', done: false });
    handler.handleChunk({ delta: 'world', done: false });

    expect(onChunk).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);

    expect(onChunk).toHaveBeenCalledWith('Hello world');
    onChunk.mockClear();

    handler.handleChunk({ delta: '!', done: false });
    vi.advanceTimersByTime(50);
    expect(onChunk).toHaveBeenCalledWith('!');
  });

  it('should flush remaining buffer on done', () => {
    const onChunk = vi.fn();
    const onComplete = vi.fn();
    const onError = vi.fn();

    const handler = new StreamingHandler(onChunk, onComplete, onError);
    handler.handleChunk({ delta: 'Final text', done: false });
    handler.handleChunk({
      delta: '',
      done: true,
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
    });

    expect(onChunk).toHaveBeenCalledWith('Final text');
    expect(onComplete).toHaveBeenCalledWith({ promptTokens: 10, completionTokens: 20, totalTokens: 30 });
  });

  it('should forward errors and clean up timers', () => {
    const onChunk = vi.fn();
    const onComplete = vi.fn();
    const onError = vi.fn();

    const handler = new StreamingHandler(onChunk, onComplete, onError);
    handler.handleChunk({ delta: 'Some text', done: false });

    const err = new Error('fail');
    handler.handleError(err);

    expect(onError).toHaveBeenCalledWith(err);
    vi.advanceTimersByTime(50);
    expect(onChunk).not.toHaveBeenCalled();
  });
});
