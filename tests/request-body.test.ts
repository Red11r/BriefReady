import { describe, expect, it } from 'vitest';
import { readBoundedRequestBody } from '@/lib/server/request-body';

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('readBoundedRequestBody', () => {
  it('reads a body exactly at the byte limit', async () => {
    await expect(readBoundedRequestBody(streamOf('brief', ' ready'), 11)).resolves.toBe(
      'brief ready',
    );
  });

  it('decodes multi-byte UTF-8 characters split across chunks', async () => {
    const encoded = new TextEncoder().encode('₹15k 🚀');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoded.subarray(0, 2));
        controller.enqueue(encoded.subarray(2, 9));
        controller.enqueue(encoded.subarray(9));
        controller.close();
      },
    });
    await expect(readBoundedRequestBody(stream, encoded.byteLength)).resolves.toBe(
      '₹15k 🚀',
    );
  });

  it('stops and returns null when streamed bytes exceed the limit', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('1234'));
      },
      cancel() {
        cancelled = true;
      },
    });

    await expect(readBoundedRequestBody(body, 3)).resolves.toBeNull();
    expect(cancelled).toBe(true);
  });

  it('returns an empty string when the request has no body', async () => {
    await expect(readBoundedRequestBody(null, 3)).resolves.toBe('');
  });
});
