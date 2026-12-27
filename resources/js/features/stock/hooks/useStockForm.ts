import { useMemo, useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { dateInputValueAfterDays, toDateInputValue } from '@/shared/lib/date';
import type { Category } from '@/shared/types/catalog';
import { createStock, deleteStock, updateStock } from '../api';
import type { StockPayload } from '../api';
import type { Stock, StockFormProduct } from '../types';

export type StockFormValues = {
  category_id: string;
  product_id: string;
  quantity: string;
  consumption_interval_days: string;
  next_purchase_date: string;
};

type Params = {
  stock: Stock | null;
  products: StockFormProduct[];
};

const FIELDS: (keyof StockFormValues)[] = [
  'product_id',
  'quantity',
  'consumption_interval_days',
  'next_purchase_date',
];

/** 予定日の欄の値がどこから来たか。initial は開いたときのまま、auto は計算、manual は手入力 */
type DateSource = 'initial' | 'auto' | 'manual';

/** 入力が揃っていない、または範囲外なら空文字を返す */
function calculatedDate(quantity: string, intervalDays: string): string {
  const count = Number(quantity);
  const days = Number(intervalDays);
  const isValid =
    Number.isInteger(count) &&
    Number.isInteger(days) &&
    count >= 1 &&
    count <= 99 &&
    days >= 1 &&
    days <= 365;

  return isValid ? dateInputValueAfterDays(count * days) : '';
}

function stockFormDefaults(stock: Stock | null): StockFormValues {
  if (stock === null) {
    return {
      category_id: '',
      product_id: '',
      quantity: '1',
      consumption_interval_days: '',
      next_purchase_date: '',
    };
  }

  return {
    category_id: String(stock.product.category.id),
    product_id: String(stock.product.id),
    quantity: String(stock.quantity),
    consumption_interval_days: String(stock.consumption_interval_days),
    next_purchase_date: toDateInputValue(stock.next_purchase_date),
  };
}

export function useStockForm({ stock, products }: Params) {
  const form = useForm<StockFormValues>({ defaultValues: stockFormDefaults(stock) });
  const categoryId = useWatch({ control: form.control, name: 'category_id' });
  const isEdit = stock !== null;
  const intervalEdited = useRef(false);
  const dateSource = useRef<DateSource>('initial');

  const categories = useMemo(() => {
    const unique = new Map<number, Category>();

    products.forEach((product) => unique.set(product.category.id, product.category));

    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  }, [products]);

  const visibleProducts = useMemo(
    () =>
      categoryId === ''
        ? []
        : products.filter((product) => String(product.category_id) === categoryId),
    [products, categoryId],
  );

  function keepsSavedDate(values: StockFormValues): boolean {
    return (
      stock !== null &&
      dateSource.current === 'initial' &&
      Number(values.quantity) === stock.quantity &&
      Number(values.consumption_interval_days) === stock.consumption_interval_days
    );
  }

  function refreshDate() {
    if (dateSource.current === 'manual') {
      return;
    }

    const values = form.getValues();

    form.setValue(
      'next_purchase_date',
      stock !== null && keepsSavedDate(values)
        ? toDateInputValue(stock.next_purchase_date)
        : calculatedDate(values.quantity, values.consumption_interval_days),
    );
  }

  function handleQuantityChange() {
    refreshDate();
  }

  function handleIntervalChange() {
    intervalEdited.current = true;
    refreshDate();
  }

  function handleDateChange(value: string) {
    dateSource.current = value === '' ? 'auto' : 'manual';
  }

  /* 日付欄は年月日の一部を消しただけでも空文字を返す。入力の途中で計算値に
   * 置き換えないよう、空欄の補充は欄を離れたときに行う。 */
  function handleDateBlur() {
    refreshDate();
  }

  function handleCategoryChange() {
    form.setValue('product_id', '');
  }

  function handleProductChange(productId: string) {
    if (intervalEdited.current) {
      return;
    }

    const product = products.find((candidate) => String(candidate.id) === productId);
    const days = product?.initial_consumption_interval_days;

    form.setValue(
      'consumption_interval_days',
      days === null || days === undefined ? '' : String(days),
    );
    refreshDate();
  }

  function applyErrors(errors: Record<string, string>) {
    FIELDS.forEach((field) => {
      if (errors[field]) {
        form.setError(field, { message: errors[field] });
      }
    });
  }

  function submit(values: StockFormValues) {
    const sendsDate = dateSource.current === 'manual' || keepsSavedDate(values);
    const payload: StockPayload = {
      quantity: Number(values.quantity),
      consumption_interval_days: Number(values.consumption_interval_days),
      next_purchase_date: sendsDate ? values.next_purchase_date : null,
    };

    if (stock !== null) {
      return updateStock(stock.id, payload, applyErrors);
    }

    return createStock({ ...payload, product_id: Number(values.product_id) }, applyErrors);
  }

  function remove() {
    if (stock === null) {
      return;
    }

    deleteStock(stock.id);
  }

  return {
    form,
    isEdit,
    hasCategory: categoryId !== '',
    categories,
    visibleProducts,
    handleQuantityChange,
    handleIntervalChange,
    handleDateChange,
    handleDateBlur,
    handleCategoryChange,
    handleProductChange,
    submit,
    remove,
  };
}
