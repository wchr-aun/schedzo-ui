import type {ComponentPropsWithoutRef} from "react";
import styles from "./time-input.module.css";

type TimeInputProps = Omit<ComponentPropsWithoutRef<"input">, "type" | "className">;

// Native time input with the same chevron as the shared Dropdown trigger.
export function TimeInput(props: TimeInputProps) {
  return (
    <span className={styles.control}>
      <input {...props} className={styles.input} type="time" />
    </span>
  );
}
