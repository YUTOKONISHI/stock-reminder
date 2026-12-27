import type { VisitOptions } from '@inertiajs/core';
import { router } from '@inertiajs/react';
import notifications from '@/routes/notifications';
import pushSubscriptions from '@/routes/push-subscriptions';

export type PushSubscriptionPayload = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
};

export function storePushSubscription(payload: PushSubscriptionPayload, signal: AbortSignal) {
  return sendWithoutCommonToast(signal, (options) =>
    router.post(pushSubscriptions.store.url(), payload, options),
  );
}

export function destroyPushSubscription(endpoint: string, signal: AbortSignal) {
  return sendWithoutCommonToast(signal, (options) =>
    router.delete(pushSubscriptions.destroy.url(), { data: { endpoint }, ...options }),
  );
}

/** 失敗しても共通のトーストを出さず、成否を返す。知らせるのは呼び出し側の役目。 */
function sendWithoutCommonToast(signal: AbortSignal, send: (options: VisitOptions) => void) {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false);

      return;
    }

    let succeeded = false;

    send({
      preserveScroll: true,
      preserveState: true,
      onCancelToken: ({ cancel }) => signal.addEventListener('abort', () => cancel()),
      /* false を返すと、Inertia は router.on のイベントを呼び出さない。 */
      onNetworkError: () => false,
      onHttpException: () => false,
      onSuccess: () => {
        succeeded = true;
      },
      /* 中止したときも呼ばれる。 */
      onFinish: () => resolve(succeeded),
    });
  });
}

export function markNotificationAsRead(id: number, onSuccess: () => void) {
  router.patch(notifications.read.url(id), {}, { preserveScroll: true, onSuccess });
}

export function markNotificationAsUnread(id: number) {
  router.patch(notifications.unread.url(id), {}, { preserveScroll: true });
}

export function markAllNotificationsAsRead(onRead: (ids: number[]) => void) {
  router.patch(
    notifications.readAll.url(),
    {},
    {
      preserveScroll: true,
      onFlash: ({ readIds }) => {
        if (readIds !== undefined) {
          onRead(readIds);
        }
      },
    },
  );
}

export function markNotificationsAsUnread(ids: number[]) {
  router.patch(notifications.unreadMany.url(), { ids }, { preserveScroll: true });
}
