import type { ComponentProps, Ref } from 'react';
import type { Category } from '@/shared/types/catalog';

type Props = Omit<ComponentProps<'div'>, 'onChange' | 'ref' | 'role'> & {
  name: string;
  value: string;
  categories: Category[];
  onChange: (value: string) => void;
  /** 未選択のエラーでフォーカスを移す先。先頭のラジオボタンに付ける */
  inputRef: Ref<HTMLInputElement>;
};

export function CategoryRadioGroup({
  name,
  value,
  categories,
  onChange,
  inputRef,
  ...props
}: Props) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-2" {...props}>
      {categories.map((category, index) => (
        <label
          key={category.id}
          className="relative flex min-h-11 max-w-full cursor-pointer items-center rounded-md border border-line-strong px-3 py-2 font-medium text-ink has-checked:border-primary-600 has-checked:bg-primary-600 has-checked:text-white has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
        >
          <input
            ref={index === 0 ? inputRef : undefined}
            type="radio"
            name={name}
            value={category.id}
            checked={value === String(category.id)}
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          <span className="min-w-0 break-words">{category.name}</span>
        </label>
      ))}
    </div>
  );
}
