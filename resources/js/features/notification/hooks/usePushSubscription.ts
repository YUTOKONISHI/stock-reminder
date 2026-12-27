import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { needsManualInstall } from '@/shared/lib/displayMode';
import { useHydrated } from '@/shared/lib/useHydrated';
import { destroyPushSubscription, storePushSubscription } from '../api';
import type { PushSubscriptionPayload } from '../api';

/** checking はサーバーで描くとき。端末の対応状況はブラウザでしか分からない。 */
export type PushSubscriptionStatus =
  'checking' | 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

export type PushSubscriptionProgress = 'idle' | 'requesting-permission' | 'processing';

const TIMEOUT_MS = 10_000;

/* 画面を移っても順番を守れるよう、コンポーネントの外に置く。 */
let lastTask: Promise<unknown> = Promise.resolve();

export function usePushSubscription(vapidPublicKey: string) {
  const hydrated = useHydrated();
  const [changedStatus, setStatus] = useState<PushSubscriptionStatus | null>(null);
  const [progress, setProgress] = useState<PushSubscriptionProgress>('idle');
  const busyRef = useRef(false);
  const status = changedStatus ?? (hydrated ? readStatus() : 'checking');

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      return;
    }

    navigator.serviceWorker.getRegistration('/app/').then(async (registration) => {
      const subscription = await registration?.pushManager.getSubscription();

      if (subscription) {
        setStatus('on');
      }
    });
  }, []);

  function readStatus(): PushSubscriptionStatus {
    if (!('serviceWorker' in navigator)) {
      return 'unsupported';
    }

    if (!('PushManager' in window) || !('Notification' in window)) {
      return needsManualInstall() ? 'needs-install' : 'unsupported';
    }

    if (Notification.permission === 'denied') {
      return 'denied';
    }

    return 'off';
  }

  async function subscribe() {
    if (busyRef.current) {
      return;
    }

    busyRef.current = true;

    if (Notification.permission === 'default') {
      setProgress('requesting-permission');
    }

    try {
      /* iOS の Safari は操作の直後でないと許可を求められないので、これより前に await を置けない。 */
      const permission = await Notification.requestPermission();

      if (permission !== 'granted') {
        setStatus(permission === 'denied' ? 'denied' : 'off');

        return;
      }

      setProgress('processing');

      const subscribed = await runWithTimeout((signal) =>
        createSubscription(vapidPublicKey, signal),
      );

      setStatus(subscribed ? 'on' : 'off');

      if (!subscribed) {
        showFailure('Push通知をONにできませんでした');
      }
    } catch (error) {
      console.error(error);
      showFailure('Push通知をONにできませんでした');
    } finally {
      finish();
    }
  }

  async function unsubscribe() {
    if (busyRef.current) {
      return;
    }

    busyRef.current = true;
    setProgress('processing');

    const unsubscribed = await runWithTimeout(async (signal) => {
      const removed = await removeSubscription(signal);

      /* 打ち切った後に解除が終わったときも、画面を実際の状態に合わせる。 */
      if (removed) {
        setStatus('off');
      }

      return removed;
    });

    if (!unsubscribed) {
      showFailure('Push通知をOFFにできませんでした');
    }

    finish();
  }

  function finish() {
    busyRef.current = false;
    setProgress('idle');
  }

  return {
    status,
    progress,
    subscribe,
    unsubscribe,
  };
}

/**
 * 前の処理が片付いてから task を動かし、成否を返す。例外は投げない。
 * 時間切れなら signal を中止して false を返すが、task は裏で動き続ける。signal を見て止まるのも、後始末も、task が担う。
 */
async function runWithTimeout(task: (signal: AbortSignal) => Promise<boolean>) {
  const controller = new AbortController();
  const { signal } = controller;
  const current = lastTask
    .then(() => task(signal))
    .catch((error) => {
      console.error(error);

      return false;
    });
  lastTask = current;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, TIMEOUT_MS);
  });
  const succeeded = await Promise.race([current, timeout]);
  clearTimeout(timer);

  return succeeded;
}

async function createSubscription(vapidPublicKey: string, signal: AbortSignal) {
  const registration = await navigator.serviceWorker.ready;

  if (signal.aborted) {
    return false;
  }

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  });
  const saved = await storePushSubscription(
    subscription.toJSON() as PushSubscriptionPayload,
    signal,
  );

  if (!saved || signal.aborted) {
    await subscription.unsubscribe();

    return false;
  }

  return true;
}

async function removeSubscription(signal: AbortSignal) {
  const registration = await navigator.serviceWorker.getRegistration('/app/');
  const subscription = await registration?.pushManager.getSubscription();

  if (signal.aborted) {
    return false;
  }

  if (subscription) {
    const destroyed = await destroyPushSubscription(subscription.endpoint, signal);

    if (!destroyed) {
      return false;
    }

    await subscription.unsubscribe();
  }

  return true;
}

function showFailure(message: string) {
  toast.error(message, { description: '時間をおいて、もう一度お試しください' });
}

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);

  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}
