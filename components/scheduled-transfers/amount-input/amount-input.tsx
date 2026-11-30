import {formatMoney} from "@/lib/formatting/money";
import styles from "./amount-input.module.css";

// A whole-pence input that previews its value in pounds.
export function AmountInput({
  autoFocus,
  currency,
  disabled,
  id,
  onChange,
  placeholder,
  required,
  value,
}: {
  autoFocus?: boolean;
  currency: string;
  disabled?: boolean;
  id: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  value: string;
}) {
  return (
    <div className={styles.control}>
      <input
        id={id}
        name="amount"
        type="text"
        autoComplete="off"
        inputMode="numeric"
        pattern="[0-9]*"
        value={value}
        onChange={(event) => {
          if (/^\d*$/.test(event.target.value)) onChange(event.target.value);
        }}
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        autoFocus={autoFocus}
      />
      <output
        className={styles.value}
        htmlFor={id}
        aria-label="Value in pounds"
        aria-live="polite"
      >
        {value ? formatMoney(Number(value), currency) : null}
      </output>
    </div>
  );
}
