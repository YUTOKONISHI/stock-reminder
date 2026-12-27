import { router } from '@inertiajs/react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stock, StockFormProduct } from '@/features/stock/types';
import type { Category } from '@/shared/types/catalog';
import StockForm from './form';

vi.mock('@inertiajs/react', () => ({
  Head: () => null,
  Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  router: { post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  usePage: () => ({ props: { auth: { user: { household_size: 2 } } } }),
}));

const DAILY: Category = { id: 1, name: '日用品' };
const FOOD: Category = { id: 2, name: '食品' };

function product(id: number, name: string, category: Category): StockFormProduct {
  return {
    id,
    name,
    category_id: category.id,
    category,
    default_consumption_interval_days: 30,
    initial_consumption_interval_days: 15,
  };
}

const PRODUCTS = [product(10, 'ティッシュ', DAILY), product(20, '米', FOOD)];

const STOCK: Stock = {
  id: 100,
  product: PRODUCTS[0],
  quantity: 2,
  consumption_interval_days: 7,
  next_purchase_date: '2026-10-01',
  last_purchased_on: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('追加', () => {
  it('カテゴリを1回押すと選ばれ、商品を選べるようになる', async () => {
    render(<StockForm products={PRODUCTS} stock={null} />);

    const productSelect = screen.getByRole('combobox', { name: '商品名' });
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(productSelect).toBeDisabled();

    await userEvent.click(screen.getByRole('radio', { name: '日用品' }));

    expect(screen.getByRole('radio', { name: '日用品' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '食品' })).not.toBeChecked();
    expect(productSelect).toBeEnabled();
  });

  it('カテゴリを選ばずに保存すると、エラーを出して送信しない', async () => {
    render(<StockForm products={PRODUCTS} stock={null} />);

    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByText('カテゴリを選択してください')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('radio')[0]).toHaveFocus());
    expect(router.post).not.toHaveBeenCalled();
  });

  it('ストック数は1から始まり、触れて打つと置き換わる', async () => {
    render(<StockForm products={PRODUCTS} stock={null} />);

    const quantity = screen.getByLabelText('ストック数');
    expect(quantity).toHaveValue(1);

    await userEvent.tab();
    quantity.focus();
    await userEvent.keyboard('3');

    expect(quantity).toHaveValue(3);
  });
});

describe('編集', () => {
  it('カテゴリはラジオボタンにせず、変更できない欄で出す', () => {
    render(<StockForm products={PRODUCTS} stock={STOCK} />);

    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'カテゴリ' })).toBeDisabled();
    expect(screen.getByLabelText('ストック数')).toHaveValue(2);
  });
});
