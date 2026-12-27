import { router } from '@inertiajs/react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category } from '@/shared/types/catalog';
import type { Stock, StockFormProduct } from '../types';
import { useStockForm } from './useStockForm';

const DAILY: Category = { id: 1, name: '日用品' };
const FOOD: Category = { id: 2, name: '食品' };

/** ストック設定画面が受け取る商品。initial_consumption_interval_days は世帯人数の補正後の値。 */
function product(
  id: number,
  name: string,
  category: Category,
  initialDays: number,
): StockFormProduct {
  return {
    id,
    name,
    category_id: category.id,
    category,
    default_consumption_interval_days: 7,
    initial_consumption_interval_days: initialDays,
  };
}

const TISSUE = product(10, 'ティッシュ', DAILY, 14);
const DETERGENT = product(11, '洗剤', DAILY, 30);
const SOY_SAUCE = product(20, '醤油', FOOD, 60);

const PRODUCTS: StockFormProduct[] = [TISSUE, DETERGENT, SOY_SAUCE];

/** 編集中のストック。既定はティッシュを2個、消費日数7日、予定日は2026-10-01。 */
function stock(overrides: Partial<Stock> = {}): Stock {
  return {
    id: 100,
    product: TISSUE,
    quantity: 2,
    consumption_interval_days: 7,
    next_purchase_date: '2026-10-01T00:00:00.000000Z',
    last_purchased_on: null,
    ...overrides,
  };
}

vi.mock('@inertiajs/react', () => ({
  router: { post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('初期値', () => {
  it('新規ならストック数だけ1で、ほかは空になる', () => {
    const { result } = renderHook(() => useStockForm({ stock: null, products: PRODUCTS }));

    expect(result.current.form.getValues()).toEqual({
      category_id: '',
      product_id: '',
      quantity: '1',
      consumption_interval_days: '',
      next_purchase_date: '',
    });
    expect(result.current.isEdit).toBe(false);
    expect(result.current.hasCategory).toBe(false);
  });

  it('編集ならストックの値が入り、isEdit が true になる', () => {
    const { result } = renderHook(() => useStockForm({ stock: stock(), products: PRODUCTS }));
    expect(result.current.hasCategory).toBe(true);
    expect(result.current.form.getValues()).toEqual({
      category_id: '1',
      product_id: '10',
      quantity: '2',
      consumption_interval_days: '7',
      next_purchase_date: '2026-10-01',
    });
    expect(result.current.isEdit).toBe(true);
  });
});

describe('カテゴリ', () => {
  it('商品の重複を除いて名前順に並べる', () => {
    const { result } = renderHook(() => useStockForm({ stock: stock(), products: PRODUCTS }));
    expect(result.current.categories).toEqual([FOOD, DAILY]);
  });

  it('カテゴリ未選択なら商品の候補は空になる', () => {
    const { result } = renderHook(() => useStockForm({ stock: null, products: PRODUCTS }));
    expect(result.current.visibleProducts).toEqual([]);
  });

  it('選んだカテゴリの商品だけを候補に出す', () => {
    const { result } = renderHook(() => useStockForm({ stock: null, products: PRODUCTS }));
    act(() => {
      result.current.form.setValue('category_id', '2');
    });

    expect(result.current.visibleProducts).toEqual([SOY_SAUCE]);
  });

  it('カテゴリを変えると選択中の商品がクリアされる', () => {
    const { result } = renderHook(() => useStockForm({ stock: null, products: PRODUCTS }));

    act(() => {
      result.current.form.setValue('category_id', '1');
      result.current.form.setValue('product_id', '10');
    });

    act(() => {
      result.current.form.setValue('category_id', '2');
      result.current.handleCategoryChange();
    });

    expect(result.current.form.getValues().product_id).toBe('');
  });
});

describe('消費日数の自動入力', () => {
  it('商品を選ぶと初期の消費日数が入る', () => {
    const { result } = renderHook(() => useStockForm({ stock: null, products: PRODUCTS }));

    act(() => {
      result.current.form.setValue('category_id', '1');
      result.current.form.setValue('product_id', '10');
      result.current.handleProductChange('10');
    });

    expect(result.current.form.getValues().consumption_interval_days).toBe('14');
  });

  it('手で消費日数を触った後は上書きしない', () => {
    const { result } = renderHook(() => useStockForm({ stock: stock(), products: PRODUCTS }));
    act(() => {
      result.current.form.setValue('consumption_interval_days', '20');
      result.current.handleIntervalChange();
      result.current.handleProductChange('11');
    });

    expect(result.current.form.getValues().consumption_interval_days).toBe('20');
  });
});

describe('次回購入予定日の自動計算', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-05T09:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(target: Stock | null) {
    const { result } = renderHook(() => useStockForm({ stock: target, products: PRODUCTS }));

    return {
      date: () => result.current.form.getValues().next_purchase_date,
      setQuantity: (value: string) =>
        act(() => {
          result.current.form.setValue('quantity', value);
          result.current.handleQuantityChange();
        }),
      setInterval: (value: string) =>
        act(() => {
          result.current.form.setValue('consumption_interval_days', value);
          result.current.handleIntervalChange();
        }),
      chooseProduct: (id: string) => act(() => result.current.handleProductChange(id)),
      setDate: (value: string) =>
        act(() => {
          result.current.form.setValue('next_purchase_date', value);
          result.current.handleDateChange(value);
        }),
      leaveDate: () => act(() => result.current.handleDateBlur()),
      sentDate: () => {
        void result.current.submit(result.current.form.getValues());

        const method = target === null ? router.post : router.put;

        return (vi.mocked(method).mock.lastCall?.[1] as { next_purchase_date: string | null })
          .next_purchase_date;
      },
    };
  }

  it('追加では、商品を選ぶだけでストック数1の日付が入る', () => {
    const form = setup(null);

    form.chooseProduct('10');
    expect(form.date()).toBe('2026-09-19');
  });

  it('追加では、ストック数と消費日数が揃うと計算した日付が入り、送信は null にする', () => {
    const form = setup(null);

    form.setQuantity('2');
    expect(form.date()).toBe('');

    form.chooseProduct('10');
    expect(form.date()).toBe('2026-10-03');
    expect(form.sentDate()).toBeNull();
  });

  it.each(['', '0', '100', '1.5'])('ストック数が「%s」なら空にする', (quantity) => {
    const form = setup(null);

    form.setQuantity('2');
    form.setInterval('7');
    form.setQuantity(quantity);

    expect(form.date()).toBe('');
  });

  it('編集で何も変えなければ、今の予定日をそのまま送る', () => {
    expect(setup(stock()).sentDate()).toBe('2026-10-01');
  });

  it('編集でストック数か消費日数を変えると計算し直し、元の値に戻すと今の予定日に戻る', () => {
    const form = setup(stock());

    form.setQuantity('3');
    expect(form.date()).toBe('2026-09-26');
    expect(form.sentDate()).toBeNull();

    form.setQuantity('2');
    expect(form.date()).toBe('2026-10-01');
    expect(form.sentDate()).toBe('2026-10-01');

    form.setInterval('10');
    expect(form.date()).toBe('2026-09-25');
  });

  it('手で変えた日付は、ストック数を変えても残して送る', () => {
    const form = setup(stock());

    form.setDate('2026-12-01');
    form.setQuantity('3');

    expect(form.date()).toBe('2026-12-01');
    expect(form.sentDate()).toBe('2026-12-01');
  });

  it('日付を空にして欄を離れると、値を変えていなくても計算した日付になる', () => {
    const form = setup(stock());

    form.setDate('');
    expect(form.date()).toBe('');

    form.leaveDate();
    expect(form.date()).toBe('2026-09-19');
    expect(form.sentDate()).toBeNull();
  });
});

describe('submit', () => {
  it('新規は product_id を含めて数値に変換して送る', () => {
    const { result } = renderHook(() => useStockForm({ stock: null, products: PRODUCTS }));

    result.current.handleDateChange('2026-10-01');
    result.current.submit({
      category_id: '1',
      product_id: '10',
      quantity: '2',
      consumption_interval_days: '14',
      next_purchase_date: '2026-10-01',
    });

    expect(router.post).toHaveBeenCalledWith(
      '/app/stocks',
      {
        product_id: 10,
        quantity: 2,
        consumption_interval_days: 14,
        next_purchase_date: '2026-10-01',
      },
      expect.anything(),
    );
  });

  it('編集は product_id を送らない', () => {
    const { result } = renderHook(() => useStockForm({ stock: stock(), products: PRODUCTS }));
    result.current.handleDateChange('2026-10-01');
    result.current.submit({
      category_id: '1',
      product_id: '10',
      quantity: '2',
      consumption_interval_days: '14',
      next_purchase_date: '2026-10-01',
    });

    expect(router.put).toHaveBeenCalledWith(
      '/app/stocks/100',
      {
        quantity: 2,
        consumption_interval_days: 14,
        next_purchase_date: '2026-10-01',
      },
      expect.anything(),
    );
  });

  it('予定日が空欄なら null にする', () => {
    const { result } = renderHook(() => useStockForm({ stock: null, products: PRODUCTS }));

    result.current.submit({
      category_id: '1',
      product_id: '10',
      quantity: '2',
      consumption_interval_days: '14',
      next_purchase_date: '',
    });

    expect(router.post).toHaveBeenCalledWith(
      '/app/stocks',
      {
        product_id: 10,
        quantity: 2,
        consumption_interval_days: 14,
        next_purchase_date: null,
      },
      expect.anything(),
    );
  });

  it('サーバのエラーを項目ごとに割り当てる', () => {
    const { result } = renderHook(() => {
      const form = useStockForm({ stock: null, products: PRODUCTS });

      void form.form.formState.errors;

      return form;
    });

    result.current.submit({
      category_id: '1',
      product_id: '10',
      quantity: '0',
      consumption_interval_days: '14',
      next_purchase_date: '',
    });

    const { onError } = vi.mocked(router.post).mock.calls[0][2] ?? {};

    act(() => {
      onError?.({
        product_id: 'この商品は既に登録されています',
        quantity: 'ストック数は1以上の値にしてください。',
        category_id: 'フォームには無い項目',
      });
    });

    const { errors } = result.current.form.formState;

    expect(errors.product_id?.message).toBe('この商品は既に登録されています');
    expect(errors.quantity?.message).toBe('ストック数は1以上の値にしてください。');
    expect(errors.category_id).toBeUndefined();
  });

  it.each([
    ['登録', null, 'post'],
    ['編集', stock(), 'put'],
  ] as const)('%sは onFinish が呼ばれるまで完了しない', async (_name, target, method) => {
    const { result } = renderHook(() => useStockForm({ stock: target, products: PRODUCTS }));
    let finished = false;

    const submitting = result.current
      .submit({
        category_id: '1',
        product_id: '10',
        quantity: '2',
        consumption_interval_days: '14',
        next_purchase_date: '2026-10-01',
      })
      .then(() => {
        finished = true;
      });

    await Promise.resolve();
    expect(finished).toBe(false);

    const options = vi.mocked(router[method]).mock.calls[0][2] as { onFinish: () => void };

    options.onFinish();
    await submitting;
    expect(finished).toBe(true);
  });
});

describe('remove', () => {
  it('新規では何もしない', () => {
    const { result } = renderHook(() => useStockForm({ stock: null, products: PRODUCTS }));

    result.current.remove();

    expect(router.delete).not.toHaveBeenCalled();
  });
});
