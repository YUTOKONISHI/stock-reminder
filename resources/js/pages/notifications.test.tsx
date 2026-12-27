import { router } from '@inertiajs/react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  PushSubscriptionProgress,
  PushSubscriptionStatus,
} from '@/features/notification/hooks/usePushSubscription';
import type { NotificationLog } from '@/features/notification/types';
import type { Paginated } from '@/shared/types/pagination';
import Notifications from './notifications';

vi.mock('@inertiajs/react', () => ({
  Head: () => null,
  Link: ({ children }: { children?: ReactNode }) => <>{children}</>,
  usePage: () => ({ url: '/app/notifications' }),
  router: { patch: vi.fn() },
}));

/* AppShell が置いている Toaster も sonner から来るので一緒に塞ぐ。 */
vi.mock('sonner', () => ({
  toast: { success: vi.fn() },
  Toaster: () => null,
}));

/* usePushSubscription には専用のテストがあるので、ここは状態と関数だけ差し替える。
 * status と progress はテストごとに beforeEach で戻す。 */
let pushStatus: PushSubscriptionStatus = 'off';
let pushProgress: PushSubscriptionProgress = 'idle';
const subscribe = vi.fn();
const unsubscribe = vi.fn();

vi.mock('@/features/notification/hooks/usePushSubscription', () => ({
  usePushSubscription: () => ({
    status: pushStatus,
    progress: pushProgress,
    subscribe,
    unsubscribe,
  }),
}));

function notification(overrides: Partial<NotificationLog> = {}): NotificationLog {
  return {
    id: 1,
    title: '買い忘れがあります',
    description: 'ティッシュの予定日を過ぎています',
    status: 'unread',
    created_at: '2026-09-23T09:00:00.000000Z',
    ...overrides,
  };
}

/** last_page を1にしてページ送りが描かれない形にする。 */
function paginated(data: NotificationLog[]): Paginated<NotificationLog> {
  return {
    data,
    current_page: 1,
    last_page: 1,
    per_page: 20,
    total: data.length,
    from: data.length > 0 ? 1 : null,
    to: data.length > 0 ? data.length : null,
  };
}

function renderPage(notifications: NotificationLog[] = [notification()]) {
  return render(
    <Notifications notifications={paginated(notifications)} vapidPublicKey="dummy-key" />,
  );
}

function page() {
  return <Notifications notifications={paginated([])} vapidPublicKey="dummy-key" />;
}

function patchOptions(call = 0) {
  return vi.mocked(router.patch).mock.calls[call][2] as {
    onSuccess?: () => void;
    onFlash?: (flash: { readIds?: number[] }) => void;
  };
}

beforeEach(() => {
  pushStatus = 'off';
  pushProgress = 'idle';
  vi.clearAllMocks();
});

describe('通知の履歴', () => {
  /* 未読だけに絞るのは NotificationController の担当。ここで確かめられるのは
   * 渡された通知を題名・説明・日付の形で描くことだけ。 */
  it('渡された通知を並べる', () => {
    renderPage([
      notification({ id: 1 }),
      notification({ id: 2, title: '今日買うものがあります', description: '醤油が予定日です' }),
    ]);

    const rows = screen.getAllByRole('listitem');

    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('買い忘れがあります');
    expect(rows[0]).toHaveTextContent('ティッシュの予定日を過ぎています');
    expect(rows[0]).toHaveTextContent('2026/09/23');
    expect(rows[1]).toHaveTextContent('今日買うものがあります');
    expect(rows[1]).toHaveTextContent('醤油が予定日です');
  });

  it('1件も無ければその旨を出す', () => {
    renderPage([]);
    expect(screen.getByText('未読の通知はありません')).toBeInTheDocument();
  });

  it('チェックを付けると既読にする', () => {
    renderPage([notification({ id: 5 })]);

    fireEvent.click(screen.getByRole('button', { name: '「買い忘れがあります」を既読にする' }));

    expect(router.patch).toHaveBeenCalledWith('/app/notifications/5/read', {}, expect.anything());
  });

  it('既読にするとトーストを出す', () => {
    renderPage([notification({ id: 5 })]);

    fireEvent.click(screen.getByRole('button', { name: '「買い忘れがあります」を既読にする' }));

    const { onSuccess } = patchOptions(0);

    onSuccess?.();

    expect(toast.success).toHaveBeenCalledWith('既読にしました', {
      action: { label: '元に戻す', onClick: expect.any(Function) },
    });
  });

  it('トーストの「元に戻す」で未読へ戻す', () => {
    renderPage([notification({ id: 5 })]);

    fireEvent.click(screen.getByRole('button', { name: '「買い忘れがあります」を既読にする' }));

    patchOptions().onSuccess?.();

    const [, options] = vi.mocked(toast.success).mock.calls[0];
    (options as unknown as { action: { onClick: () => void } }).action.onClick();

    expect(router.patch).toHaveBeenCalledWith('/app/notifications/5/unread', {}, expect.anything());
  });
});

describe('すべて既読', () => {
  it('未読があるときだけ出す', () => {
    const { unmount } = renderPage([notification()]);

    expect(screen.getByRole('button', { name: 'すべて既読' })).toBeInTheDocument();

    unmount();
    renderPage([]);

    expect(screen.queryByRole('button', { name: 'すべて既読' })).not.toBeInTheDocument();
  });

  it('押すと未読をまとめて既読にする', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'すべて既読' }));

    expect(router.patch).toHaveBeenCalledWith('/app/notifications/read-all', {}, expect.anything());
  });

  it('既読にした件数をトーストに出し、「元に戻す」で同じIDを未読へ戻す', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'すべて既読' }));

    patchOptions().onFlash?.({ readIds: [3, 7] });

    const [message, options] = vi.mocked(toast.success).mock.calls[0];

    expect(message).toBe('2件を既読にしました');

    (options as unknown as { action: { onClick: () => void } }).action.onClick();

    expect(router.patch).toHaveBeenLastCalledWith(
      '/app/notifications/unread',
      { ids: [3, 7] },
      expect.anything(),
    );
  });
});

describe('通知スイッチ', () => {
  it('購読していればONになる', () => {
    pushStatus = 'on';
    renderPage();

    expect(screen.getByRole('switch')).toBeChecked();
  });

  it('購読していなければOFFになる', () => {
    renderPage();

    expect(screen.getByRole('switch')).not.toBeChecked();
    expect(screen.getByRole('switch')).toBeEnabled();
  });

  it('端末が対応していなければ操作できない', () => {
    pushStatus = 'unsupported';
    renderPage();

    expect(screen.getByRole('switch')).toBeDisabled();
  });

  it('通知が拒否されていれば操作できない', () => {
    pushStatus = 'denied';
    renderPage();

    expect(screen.getByRole('switch')).toBeDisabled();
  });

  it('操作できないときは理由を出す', () => {
    pushStatus = 'unsupported';
    const { unmount } = renderPage();

    expect(screen.getByText('このブラウザはPush通知に対応していません')).toBeInTheDocument();

    unmount();
    pushStatus = 'denied';
    renderPage();

    expect(
      screen.getByText('通知がブロックされています。端末またはブラウザの設定から許可してください'),
    ).toBeInTheDocument();
  });

  it('ホーム画面への追加が要るときは手順を出してスイッチを無効にする', () => {
    pushStatus = 'needs-install';
    renderPage();

    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.getByText('ホーム画面に追加すると通知を受け取れます')).toBeInTheDocument();
    expect(screen.getByText(/「ホーム画面に追加」を選ぶ/)).toBeInTheDocument();
    expect(
      screen.getByText('追加したアイコンから開き、ここで通知を有効にする'),
    ).toBeInTheDocument();
  });

  it('ONにすると購読し、OFFにすると解除する', () => {
    const { unmount } = renderPage();

    fireEvent.click(screen.getByRole('switch'));

    expect(subscribe).toHaveBeenCalled();
    expect(unsubscribe).not.toHaveBeenCalled();

    unmount();
    pushStatus = 'on';
    renderPage();

    fireEvent.click(screen.getByRole('switch'));

    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe('通知スイッチの待ち表示', () => {
  const guide = '確認画面が表示されたら、通知を許可してください';

  it('何もしていなければ、モーダルも案内も出さない', () => {
    render(page());

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByRole('switch')).toHaveAttribute('aria-disabled', 'false');
  });

  it('許可待ちでは案内を出し、モーダルは出さない', () => {
    pushProgress = 'requesting-permission';
    render(page());

    expect(screen.getByRole('status')).toHaveTextContent(guide);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('switch')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('switch')).toBeEnabled();
  });

  it('処理中はモーダルを出し、Escでは閉じない', () => {
    pushProgress = 'processing';
    render(page());

    const dialog = screen.getByRole('dialog', { name: '通知の設定を変更しています' });

    expect(dialog).toHaveAccessibleDescription('そのままお待ちください');
    expect(within(dialog).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(guide)).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { hidden: true })).toHaveAttribute('aria-disabled', 'true');

    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('モーダルが閉じるとスイッチにフォーカスを戻す', async () => {
    pushProgress = 'processing';
    const { rerender } = render(page());
    expect(screen.getByRole('switch', { hidden: true })).not.toHaveFocus();

    pushProgress = 'idle';
    rerender(page());

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('switch')).toHaveFocus());
  });
});
