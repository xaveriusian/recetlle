import type { InputHTMLAttributes } from 'react';
import { formatThousandDots } from '../lib/format';

interface IdrInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'inputMode' | 'value' | 'onChange'
  > {
  /** Raw integer digits string (e.g. `"10000000"` or `""`). */
  value: string;
  /** Called with raw digits string (without dot separators). */
  onValueChange: (rawDigits: string) => void;
}

/**
 * Numeric-keyboard IDR input that automatically formats values with
 * 3-digit dot separators (`10.000.000`) while storing raw integer digits.
 */
export function IdrInput({
  value,
  onValueChange,
  className = 'input',
  ...rest
}: IdrInputProps) {
  const displayValue = formatThousandDots(value);

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      pattern="[0-9.]*"
      autoComplete="off"
      className={`${className} idr-input`}
      value={displayValue}
      onChange={(e) => {
        const nextDigits = e.target.value
          .replace(/\D/g, '')
          .replace(/^0+(?=\d)/, '');
        onValueChange(nextDigits);
      }}
    />
  );
}
