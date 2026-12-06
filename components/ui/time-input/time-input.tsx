import type {ComponentPropsWithoutRef} from "react";
import {ClockIcon} from "@/components/ui/icons/clock-icon";
import styles from "./time-input.module.css";

type TimeInputProps = Omit<ComponentPropsWithoutRef<"input">, "type" | "className">;

// Native time input with one clock icon on every browser, including Android Chrome.
export function TimeInput(props: TimeInputProps) {
  return (
    <span className={styles.control}>
      <input {...props} className={styles.input} type="time" />
      <span className={styles.icon}>
        <ClockIcon />
      </span>
    </span>
  );
}
