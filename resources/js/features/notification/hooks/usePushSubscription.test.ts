import { router } from '@inertiajs/react';
import { renderHook, waitFor } from '@testing-library/react';
import { act, createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePushSubscription } from './usePushSubscription';

vi.mock('@inertiajs/react', () => ({
  router: { post: vi.fn(), delete: vi.fn() },
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
});

const VAPID_KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

/** 端末が持つ購読。toJSON の入れ子はブラウザの PushSubscription に合わせてある。 */
function pushSubscription(endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') {
  return {
    endpoint,
    toJSON: () => ({
      endpoint,
      keys: { p256dh: 'BpublicKeyForTest', auth: 'AuthTokenForTest' },
    }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
}

type PushEnvironment = {
  /** 画面を開いた時点の許可状態。 */
  permission?: NotificationPermission;
  /** requestPermission() の応答。省略すると permission と同じ。 */
  requestedPermission?: NotificationPermission;
  /** 端末がすでに持っている購読。無ければ null。 */
  subscription?: ReturnType<typeof pushSubscription> | null;
  /** false にすると PushManager を置かず、Service Worker の登録からも外す。 */
  pushManager?: boolean;
  /** false にすると Notification を置かない。 */
  notification?: boolean;
  /** マニフェストの display のうち、いま開いている形。browser はタブで開いている状態。 */
  displayMode?: 'browser' | 'standalone' | 'fullscreen';
};

/**
 * Push通知に対応した端末を組み立てる。jsdom は PushManager も Notification も持たないので、
 * 呼ばなければ status は unsupported になる。
 */
function stubPushEnvironment({
  permission = 'default',
  requestedPermission = permission,
  subscription = null,
  pushManager: hasPushManager = true,
  notification = true,
  displayMode = 'browser',
}: PushEnvironment = {}) {
  const created = pushSubscription();
  const pushManager = {
    getSubscription: vi.fn().mockResolvedValue(subscription),
    subscribe: vi.fn().mockResolvedValue(created),
  };
  const registration = hasPushManager ? { pushManager } : {};
  const requestPermission = vi.fn().mockResolvedValue(requestedPermission);
  const serviceWorker = {
    ready: Promise.resolve(registration),
    getRegistration: vi.fn().mockResolvedValue(registration),
  };

  vi.stubGlobal('navigator', { serviceWorker });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === `(display-mode: ${displayMode})`,
  }));

  if (hasPushManager) {
    vi.stubGlobal('PushManager', class {});
  }

  if (notification) {
    vi.stubGlobal('Notification', { permission, requestPermission });
  }

  return { pushManager, requestPermission, created, serviceWorker, registration };
}

type VisitOptions = {
  onSuccess: () => void;
  onFinish: () => void;
  onCancelToken: (token: { cancel: () => void }) => void;
};

/** 応答を返さない通信。中止すると、Inertia と同じく onFinish だけを呼ぶ。 */
function holdRequest(method: 'post' | 'delete') {
  const cancel = vi.fn();

  vi.mocked(router[method]).mockImplementationOnce(((...args: unknown[]) => {
    const options = args.at(-1) as VisitOptions;

    cancel.mockImplementation(() => options.onFinish());
    options.onCancelToken({ cancel });
  }) as never);

  return { cancel };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });

  return { promise, resolve };
}

const TIMEOUT_MS = 10_000;

function advance(ms = 0) {
  return act(() => vi.advanceTimersByTimeAsync(ms));
}

/** 画面を開いた時点の購読の確認が終わるまで待つ。 */
async function renderSettled() {
  const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

  await advance();

  return result;
}

function expectFailed(message: string) {
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith(message, {
    description: '時間をおいて、もう一度お試しください',
  });
}

const ON_FAILED = 'Push通知をONにできませんでした';
const OFF_FAILED = 'Push通知をOFFにできませんでした';

function respondToStore(saved: boolean) {
  vi.mocked(router.post).mockImplementationOnce(((
    _url: string,
    _data: unknown,
    options: VisitOptions,
  ) => {
    if (saved) {
      options.onSuccess();
    }

    options.onFinish();
  }) as never);
}

function respondToDestroy(destroyed: boolean) {
  vi.mocked(router.delete).mockImplementationOnce(((_url: string, options: VisitOptions) => {
    if (destroyed) {
      options.onSuccess();
    }

    options.onFinish();
  }) as never);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('status の判定', () => {
  it('サーバーで描くときは端末を見ずに checking になる', () => {
    stubPushEnvironment({ permission: 'granted' });
    let status: string | undefined;

    function Probe() {
      status = usePushSubscription(VAPID_KEY).status;

      return null;
    }

    renderToString(createElement(Probe));

    expect(status).toBe('checking');
  });

  it('Service Worker が無ければ unsupported になる', () => {
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'default' });

    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    expect(result.current.status).toBe('unsupported');
  });

  it('タブで開いていて PushManager が無ければ needs-install になる', () => {
    stubPushEnvironment({ pushManager: false });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    expect(result.current.status).toBe('needs-install');
  });

  it('タブで開いていて PushManager も Notification も無ければ needs-install になる', () => {
    stubPushEnvironment({ pushManager: false, notification: false });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    expect(result.current.status).toBe('needs-install');
  });

  it('タブで開いていて Notification だけが無ければ unsupported になる', () => {
    stubPushEnvironment({ notification: false });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    expect(result.current.status).toBe('unsupported');
  });

  it.each(['standalone', 'fullscreen'] as const)(
    '%s で開いていて PushManager が無ければ unsupported になる',
    (displayMode) => {
      stubPushEnvironment({ pushManager: false, displayMode });
      const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

      expect(result.current.status).toBe('unsupported');
    },
  );

  it('通知が拒否されていれば denied になる', () => {
    stubPushEnvironment({ permission: 'denied' });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    expect(result.current.status).toBe('denied');
  });

  it('購読していなければ off になる', async () => {
    const { pushManager } = stubPushEnvironment({ permission: 'granted' });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    await waitFor(() => {
      expect(pushManager.getSubscription).toHaveBeenCalled();
    });

    expect(result.current.status).toBe('off');
  });

  it('すでに購読していれば on になる', async () => {
    stubPushEnvironment({ permission: 'granted', subscription: pushSubscription() });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    await waitFor(() => {
      expect(result.current.status).toBe('on');
    });
  });
});

describe('subscribe', () => {
  it('許可されれば購読してAPIに送り、on になる', async () => {
    stubPushEnvironment({ permission: 'granted', subscription: pushSubscription() });
    respondToStore(true);
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    act(() => {
      result.current.subscribe();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('on');
    });
  });

  it('拒否されれば denied にして購読しない', async () => {
    stubPushEnvironment({ permission: 'denied', subscription: pushSubscription() });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    act(() => {
      result.current.subscribe();
    });
    await waitFor(() => {
      expect(result.current.status).toBe('denied');
    });
  });

  it('保留のままなら off にして購読しない', async () => {
    stubPushEnvironment({ permission: 'default', subscription: pushSubscription() });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    act(() => {
      result.current.subscribe();
    });
    await waitFor(() => {
      expect(result.current.status).toBe('off');
    });
  });

  it('VAPIDの公開鍵をUint8Arrayに変換して渡す', async () => {
    stubPushEnvironment({ permission: 'granted', subscription: pushSubscription() });
    respondToStore(true);
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    act(() => {
      result.current.subscribe();
    });

    await waitFor(() => {
      expect(router.post).toHaveBeenCalledWith(
        '/app/push-subscriptions',
        {
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
          keys: {
            auth: 'AuthTokenForTest',
            p256dh: 'BpublicKeyForTest',
          },
        },
        expect.objectContaining({ preserveScroll: true, preserveState: true }),
      );
    });
  });

  it('保存できればonになる', async () => {
    stubPushEnvironment({ permission: 'granted' });
    respondToStore(true);
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    await act(() => result.current.subscribe());

    expect(result.current.status).toBe('on');
  });

  it('保存に失敗すれば購読を解除して off に戻す', async () => {
    const { created } = stubPushEnvironment({ permission: 'granted' });
    respondToStore(false);
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    await act(() => result.current.subscribe());

    expect(created.unsubscribe).toHaveBeenCalled();
    expect(result.current.status).toBe('off');
    expect(toast.error).toHaveBeenCalled();
  });

  it('購読そのものに失敗した場合、offのままにする', async () => {
    const { pushManager } = stubPushEnvironment({ permission: 'granted' });
    pushManager.subscribe.mockRejectedValueOnce(new Error('failed'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    await act(() => result.current.subscribe());

    expect(router.post).not.toHaveBeenCalled();
    expect(result.current.status).toBe('off');
    expect(toast.error).toHaveBeenCalled();
  });
});

describe('unsubscribe', () => {
  it('購読があればAPIに削除を送り、端末側も解除して off になる', async () => {
    const subscription = pushSubscription();

    stubPushEnvironment({ permission: 'granted', subscription });
    respondToDestroy(true);
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    await waitFor(() => {
      expect(result.current.status).toBe('on');
    });

    await act(() => result.current.unsubscribe());

    expect(router.delete).toHaveBeenCalledWith(
      '/app/push-subscriptions',
      expect.objectContaining({
        data: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
        },
        preserveScroll: true,
        preserveState: true,
      }),
    );
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(result.current.status).toBe('off');
  });

  it('サーバで削除できなければ端末側の購読を残して on のままにする', async () => {
    const subscription = pushSubscription();

    stubPushEnvironment({ permission: 'granted', subscription });
    respondToDestroy(false);
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    await waitFor(() => {
      expect(result.current.status).toBe('on');
    });

    await act(() => result.current.unsubscribe());

    expect(subscription.unsubscribe).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    expect(result.current.status).toBe('on');
  });

  it('購読が無ければ何も送らずに off にする', async () => {
    stubPushEnvironment({ permission: 'granted' });
    const { result } = renderHook(() => usePushSubscription(VAPID_KEY));

    act(() => {
      result.current.unsubscribe();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('off');
    });

    expect(router.delete).not.toHaveBeenCalled();
  });
});

describe('処理中の表示と打ち切り', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('許可', () => {
    it('押した処理の中で同期的に許可を求める', async () => {
      const { requestPermission } = stubPushEnvironment();
      const result = await renderSettled();

      act(() => {
        result.current.subscribe();
        expect(requestPermission).toHaveBeenCalledTimes(1);
      });
      await advance();
    });

    it('待つ間は10秒を数えず、許可された後に処理中になる', async () => {
      const { requestPermission } = stubPushEnvironment();
      const permission = deferred<NotificationPermission>();
      requestPermission.mockReturnValue(permission.promise);
      const { cancel } = holdRequest('post');
      const result = await renderSettled();

      act(() => void result.current.subscribe());
      await advance(TIMEOUT_MS * 2);

      expect(result.current.progress).toBe('requesting-permission');
      expect(toast.error).not.toHaveBeenCalled();

      permission.resolve('granted');
      await advance(TIMEOUT_MS - 1);

      expect(result.current.progress).toBe('processing');

      await advance(1);

      expect(cancel).toHaveBeenCalled();
      expect(result.current.progress).toBe('idle');
    });

    it('拒否されれば処理中にならない', async () => {
      stubPushEnvironment({ requestedPermission: 'denied' });
      const seen: string[] = [];
      const { result } = renderHook(() => {
        const push = usePushSubscription(VAPID_KEY);
        seen.push(push.progress);

        return push;
      });

      act(() => void result.current.subscribe());
      await advance();

      expect(seen).toContain('requesting-permission');
      expect(seen).not.toContain('processing');
      expect(result.current.progress).toBe('idle');
      expect(result.current.status).toBe('denied');
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('許可済みなら許可待ちにならない', async () => {
      stubPushEnvironment({ permission: 'granted' });
      holdRequest('post');
      const seen: string[] = [];
      const { result } = renderHook(() => {
        const push = usePushSubscription(VAPID_KEY);
        seen.push(push.progress);

        return push;
      });

      act(() => void result.current.subscribe());
      await advance();

      expect(seen).toContain('processing');
      expect(seen).not.toContain('requesting-permission');

      await advance(TIMEOUT_MS);
    });
  });

  describe('二度押し', () => {
    it('ONを続けて押しても1回だけ動く', async () => {
      const { requestPermission } = stubPushEnvironment({ permission: 'granted' });
      respondToStore(true);
      const result = await renderSettled();

      act(() => {
        result.current.subscribe();
        result.current.subscribe();
      });
      await advance();

      expect(requestPermission).toHaveBeenCalledTimes(1);
      expect(router.post).toHaveBeenCalledTimes(1);
    });

    it('OFFを続けて押しても1回だけ動く', async () => {
      const { serviceWorker } = stubPushEnvironment({
        permission: 'granted',
        subscription: pushSubscription(),
      });
      respondToDestroy(true);
      const result = await renderSettled();
      serviceWorker.getRegistration.mockClear();

      act(() => {
        result.current.unsubscribe();
        result.current.unsubscribe();
      });
      await advance();

      expect(serviceWorker.getRegistration).toHaveBeenCalledTimes(1);
      expect(router.delete).toHaveBeenCalledTimes(1);
    });
  });

  describe('例外と失敗', () => {
    type Environment = ReturnType<typeof stubPushEnvironment>;
    const error = new Error('failed');

    it.each<[string, (environment: Environment) => void]>([
      ['許可', ({ requestPermission }) => requestPermission.mockRejectedValue(error)],
      [
        '準備',
        ({ serviceWorker }) => {
          serviceWorker.ready = Promise.reject(error);
        },
      ],
      ['購読', ({ pushManager }) => pushManager.subscribe.mockRejectedValue(error)],
      ['通信', () => respondToStore(false)],
      [
        '後始末の解除',
        ({ created }) => {
          respondToStore(false);
          created.unsubscribe.mockRejectedValue(error);
        },
      ],
    ])('ONの%sで失敗しても押せる状態に戻る', async (_name, fail) => {
      const environment = stubPushEnvironment({ permission: 'granted' });
      const result = await renderSettled();
      fail(environment);

      act(() => void result.current.subscribe());
      await advance();

      expect(result.current.progress).toBe('idle');
      expect(result.current.status).toBe('off');
      expectFailed(ON_FAILED);

      environment.requestPermission.mockClear();
      environment.requestPermission.mockResolvedValue('default');
      act(() => void result.current.subscribe());
      await advance();

      expect(environment.requestPermission).toHaveBeenCalledTimes(1);
    });

    it.each<[string, (environment: Environment) => void]>([
      ['準備', ({ serviceWorker }) => serviceWorker.getRegistration.mockRejectedValue(error)],
      ['購読の取得', ({ pushManager }) => pushManager.getSubscription.mockRejectedValue(error)],
      ['通信', () => respondToDestroy(false)],
      [
        '解除',
        ({ pushManager }) => {
          const subscription = pushSubscription();
          subscription.unsubscribe.mockRejectedValue(error);
          pushManager.getSubscription.mockResolvedValue(subscription);
          respondToDestroy(true);
        },
      ],
    ])('OFFの%sで失敗しても押せる状態に戻る', async (_name, fail) => {
      const environment = stubPushEnvironment({
        permission: 'granted',
        subscription: pushSubscription(),
      });
      const result = await renderSettled();
      fail(environment);

      act(() => void result.current.unsubscribe());
      await advance();

      expect(result.current.progress).toBe('idle');
      expect(result.current.status).toBe('on');
      expectFailed(OFF_FAILED);
    });
  });

  describe('ONの時間切れ', () => {
    it('準備が10秒で終わらなければ戻り、遅れて終わっても購読を作らない', async () => {
      const { serviceWorker, pushManager, registration } = stubPushEnvironment({
        permission: 'granted',
      });
      const ready = deferred<typeof registration>();
      serviceWorker.ready = ready.promise;
      const result = await renderSettled();

      act(() => void result.current.subscribe());
      await advance(TIMEOUT_MS - 1);
      expect(result.current.progress).toBe('processing');

      await advance(1);
      expect(result.current.progress).toBe('idle');
      expect(result.current.status).toBe('off');
      expectFailed(ON_FAILED);

      ready.resolve(registration);
      await advance();
      expect(pushManager.subscribe).not.toHaveBeenCalled();
    });

    it('購読が遅れてできたら解除し、サーバに送らない', async () => {
      const { pushManager, created } = stubPushEnvironment({ permission: 'granted' });
      const subscribing = deferred<typeof created>();
      pushManager.subscribe.mockReturnValue(subscribing.promise);
      const result = await renderSettled();

      act(() => void result.current.subscribe());
      await advance(TIMEOUT_MS);
      subscribing.resolve(created);
      await advance();

      expect(created.unsubscribe).toHaveBeenCalledTimes(1);
      expect(router.post).not.toHaveBeenCalled();
      expect(result.current.status).toBe('off');
      expectFailed(ON_FAILED);
    });

    it('保存中なら通信を中止し、購読を解除する', async () => {
      const { created } = stubPushEnvironment({ permission: 'granted' });
      const { cancel } = holdRequest('post');
      const result = await renderSettled();

      act(() => void result.current.subscribe());
      await advance(TIMEOUT_MS);

      expect(cancel).toHaveBeenCalledTimes(1);
      expect(created.unsubscribe).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBe('off');
      expectFailed(ON_FAILED);
    });
  });

  describe('OFFの時間切れ', () => {
    it('準備が遅れて終わっても、サーバに送らず購読も解除しない', async () => {
      const subscription = pushSubscription();
      const { serviceWorker, registration } = stubPushEnvironment({
        permission: 'granted',
        subscription,
      });
      const result = await renderSettled();
      const preparing = deferred<typeof registration>();
      serviceWorker.getRegistration.mockReturnValue(preparing.promise);

      act(() => void result.current.unsubscribe());
      await advance(TIMEOUT_MS);
      preparing.resolve(registration);
      await advance();

      expect(router.delete).not.toHaveBeenCalled();
      expect(subscription.unsubscribe).not.toHaveBeenCalled();
      expect(result.current.status).toBe('on');
      expectFailed(OFF_FAILED);
    });

    it('削除中なら通信を中止し、onのままにする', async () => {
      const subscription = pushSubscription();
      stubPushEnvironment({ permission: 'granted', subscription });
      const { cancel } = holdRequest('delete');
      const result = await renderSettled();

      act(() => void result.current.unsubscribe());
      await advance(TIMEOUT_MS);

      expect(cancel).toHaveBeenCalledTimes(1);
      expect(subscription.unsubscribe).not.toHaveBeenCalled();
      expect(result.current.progress).toBe('idle');
      expect(result.current.status).toBe('on');
      expectFailed(OFF_FAILED);
    });

    it('解除が遅れて終わったらoffになる', async () => {
      const subscription = pushSubscription();
      const unsubscribing = deferred<boolean>();
      subscription.unsubscribe.mockReturnValue(unsubscribing.promise);
      stubPushEnvironment({ permission: 'granted', subscription });
      respondToDestroy(true);
      const result = await renderSettled();

      act(() => void result.current.unsubscribe());
      await advance(TIMEOUT_MS);
      expect(result.current.progress).toBe('idle');
      expect(result.current.status).toBe('on');

      unsubscribing.resolve(true);
      await advance();
      expect(result.current.status).toBe('off');
      expectFailed(OFF_FAILED);
    });
  });

  describe('打ち切った後の2回目', () => {
    /** 1回目を、購読を作っている途中で打ち切った状態にする。 */
    async function timeOutWhileSubscribing() {
      const environment = stubPushEnvironment({ permission: 'granted' });
      const first = pushSubscription('https://fcm.googleapis.com/fcm/send/first');
      const subscribing = deferred<typeof first>();
      const cleaningUp = deferred<boolean>();
      first.unsubscribe.mockReturnValue(cleaningUp.promise);
      environment.pushManager.subscribe.mockReturnValueOnce(subscribing.promise);
      const { result, unmount } = renderHook(() => usePushSubscription(VAPID_KEY));

      act(() => void result.current.subscribe());
      await advance(TIMEOUT_MS);

      return { ...environment, first, subscribing, cleaningUp, result, unmount };
    }

    it('前の後始末が終わってから始まる', async () => {
      const { pushManager, first, subscribing, cleaningUp, result, unmount } =
        await timeOutWhileSubscribing();
      respondToStore(true);
      unmount();
      const second = await renderSettled();

      act(() => void second.current.subscribe());
      subscribing.resolve(first);
      await advance();

      expect(first.unsubscribe).toHaveBeenCalledTimes(1);
      expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
      expect(second.current.progress).toBe('processing');

      cleaningUp.resolve(true);
      await advance();

      expect(pushManager.subscribe).toHaveBeenCalledTimes(2);
      expect(second.current.status).toBe('on');
      expect(result.current.status).toBe('off');
    });

    it('待つ間に時間切れになったら、後から始まらない', async () => {
      const { pushManager, first, subscribing, cleaningUp, result } =
        await timeOutWhileSubscribing();

      act(() => void result.current.subscribe());
      await advance(TIMEOUT_MS);

      expect(result.current.progress).toBe('idle');
      expect(toast.error).toHaveBeenCalledTimes(2);

      subscribing.resolve(first);
      cleaningUp.resolve(true);
      await advance();

      expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
      expect(router.post).not.toHaveBeenCalled();
    });
  });
});
