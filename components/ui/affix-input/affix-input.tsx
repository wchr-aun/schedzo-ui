import type { ComponentPropsWithoutRef } from "react";
import styles from "./affix-input.module.css";

type AffixInputProps = Omit<ComponentPropsWithoutRef<"input">, "onChange" | "value" | "type"> & {
  onChange: (value: string) => void;
  prefix?: string;
  suffix?: string;
  value: string;
};

// A text input with a visual unit, such as "£" or "%". It keeps the raw text so
// that validation can explain a mistake instead of silently dropping keystrokes.
export function AffixInput({ className, onChange, prefix, suffix, value, ...props }: AffixInputProps) {
  return (
    <div className={[styles.control, prefix ? styles.hasPrefix : "", suffix ? styles.hasSuffix : "", className].filter(Boolean).join(" ")}>
      {prefix ? <span className={styles.prefix} aria-hidden="true">{prefix}</span> : null}
      <input
        type="text"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...props}
      />
      {suffix ? <span className={styles.suffix} aria-hidden="true">{suffix}</span> : null}
    </div>
  );
}
