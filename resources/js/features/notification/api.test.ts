import type { VisitOptions } from '@inertiajs/core';
import { router } from '@inertiajs/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { destroyPushSubscription, storePushSubscription } from './api';

vi.mock('@inertiajs/react', () => ({
  router: { post: vi.fn(), delete: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc123';

describe.each([
  {
    name: '保存',
    request: router.post,
    send: (signal: AbortSignal) =>
      storePushSubscription({ endpoint: ENDPOINT, keys: { p256dh: 'key', auth: 'auth' } }, signal),
  },
  {
    name: '削除',
    request: router.delete,
    send: (signal: AbortSignal) => destroyPushSubscription(ENDPOINT, signal),
  },
])('購読の$name', ({ request, send }) => {
  /* 応答は、モックが受け取ったコールバックをテストから呼んで表す。 */
  function sentOptions() {
    return vi.mocked(request).mock.calls[0].at(-1) as Required<VisitOptions>;
  }

  it('共通のトーストを止める', () => {
    send(new AbortController().signal);

    expect(sentOptions().onNetworkError(new Error('failed'))).toBe(false);
    expect(sentOptions().onHttpException({ status: 500, data: '', headers: {} })).toBe(false);
  });

  it('成功すれば true を返す', async () => {
    const result = send(new AbortController().signal);

    sentOptions().onSuccess({} as never);
    sentOptions().onFinish({} as never);

    expect(await result).toBe(true);
  });

  it('途中で中止すると、通信を中止して false を返す', async () => {
    const controller = new AbortController();
    const result = send(controller.signal);
    const cancel = vi.fn(() => sentOptions().onFinish({} as never));
    sentOptions().onCancelToken({ cancel });

    controller.abort();

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(await result).toBe(false);
  });

  it('中止済みなら送信せず false を返す', async () => {
    expect(await send(AbortSignal.abort())).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
});
