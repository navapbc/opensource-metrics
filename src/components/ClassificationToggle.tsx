import { useRef } from "react";
import type { Classification } from "../types.ts";

/** "unset" removes any override (falls back to the fork heuristic). */
export type ToggleValue = Classification | "unset";

const OPTIONS: { value: ToggleValue; label: string }[] = [
  { value: "internal", label: "Internal" },
  { value: "external", label: "External" },
  { value: "unset", label: "Not set" },
];

/**
 * Three-state classification control as a WAI-ARIA radiogroup: roving tabindex,
 * Left/Right/Up/Down arrow-key selection, aria-checked, visible focus, and a
 * text label per option (never color alone).
 */
export function ClassificationToggle({
  value,
  onChange,
  label,
}: {
  value: ToggleValue;
  onChange: (value: ToggleValue) => void;
  label: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = Math.max(0, OPTIONS.findIndex((o) => o.value === value));

  const move = (delta: number) => {
    const next = (activeIndex + delta + OPTIONS.length) % OPTIONS.length;
    refs.current[next]?.focus();
    onChange(OPTIONS[next].value);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    }
  };

  return (
    <div role="radiogroup" aria-label={label} className="toggle" onKeyDown={onKeyDown}>
      {OPTIONS.map((option, i) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className={`toggle__option${checked ? " toggle__option--checked" : ""}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
