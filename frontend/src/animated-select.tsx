import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Check } from "lucide-react";

export type SelectOption = { label: string; value: string };

export function AnimatedSelect({
  name,
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  name: string;
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [currentValue, setCurrentValue] = useState(value);
  useEffect(() => setCurrentValue(value), [value]);
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      options.findIndex((option) => option.value === value),
    ),
  );
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === currentValue),
  );

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  function choose(index: number) {
    const next = options[index].value;
    setCurrentValue(next);
    onChange(next);
    setActive(index);
    setOpen(false);
    button.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      if (!open) {
        setActive(selected);
        setOpen(true);
      } else {
        setActive(
          (current) =>
            (current + direction + options.length) % options.length,
        );
      }
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActive(event.key === "Home" ? 0 : options.length - 1);
      setOpen(true);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!open) {
        setActive(selected);
        setOpen(true);
      } else {
        choose(active);
      }
      return;
    }
  }

  return (
    <div ref={root} className={`animated-select relative min-w-0 ${className}`}>
      <input type="hidden" name={name} value={currentValue} />
      <m.button
        ref={button}
        type="button"
        className="secondary w-full justify-between px-3 text-[13px] font-medium"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open ? `${id}-option-${active}` : undefined}
        role="combobox"
        onClick={() => {
          setActive(selected);
          setOpen((current) => !current);
        }}
        onKeyDown={onKeyDown}
      >
        <span className="truncate">{options[selected]?.label}</span>
        <span aria-hidden="true" className="animated-select-chevron shrink-0 text-muted" />
      </m.button>
      <AnimatePresence initial={false}>
        {open && (
          <m.div
            id={id}
            role="listbox"
            aria-label={label}
            className="animated-select-listbox absolute z-40 mt-1.5 grid max-h-60 w-full min-w-[160px] gap-1 overflow-y-auto rounded-control border border-border-strong bg-shell p-1.5"
            initial={reducedMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reducedMotion ? 0 : -3 }}
            transition={{ duration: reducedMotion ? 0 : 0.14 }}
          >
            {options.map((option, index) => {
              const isSelected = index === selected;
              const isActive = index === active;
              return (
                <div
                  id={`${id}-option-${index}`}
                  key={option.value}
                  role="option"
                  aria-selected={isSelected}
                  className={`flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-[6px] px-3 py-2 text-start text-[13px] ${
                    isActive
                      ? "bg-accent-soft text-accent-ink"
                      : isSelected
                        ? "bg-surface-secondary text-foreground"
                        : "text-foreground"
                  }`}
                  onPointerDown={(event) => event.preventDefault()}
                  onPointerEnter={() => setActive(index)}
                  onClick={() => choose(index)}
                >
                  <span className="truncate">{option.label}</span>
                  {isSelected && (
                    <Check
                      size={14}
                      className="shrink-0 text-accent-ink"
                      aria-hidden="true"
                    />
                  )}
                </div>
              );
            })}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
