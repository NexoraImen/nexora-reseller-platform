import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Check, ChevronDown } from "lucide-react";

export type SelectOption = { label: string; value: string };

type MenuPosition = {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  flipUp: boolean;
};

export function AnimatedSelect({
  name,
  label,
  value,
  options,
  onChange,
  className = "",
  disabled = false,
  placeholder = "موردی موجود نیست",
}: {
  name: string;
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [currentValue, setCurrentValue] = useState(value);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  useEffect(() => setCurrentValue(value), [value]);

  const isDisabled = disabled || options.length === 0;
  useEffect(() => {
    if (isDisabled && open) setOpen(false);
  }, [isDisabled, open]);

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

  const updatePosition = useCallback(() => {
    const trigger = button.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setOpen(false);
      return;
    }
    const maxWidth = Math.max(160, window.innerWidth - 16);
    const width = Math.min(Math.max(rect.width, 160), maxWidth);
    const bottomSpace = window.innerHeight - rect.bottom;
    const flipUp = bottomSpace < 248 && rect.top > bottomSpace;
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    setMenuPos({
      top: flipUp ? undefined : rect.bottom + 6,
      bottom: flipUp ? window.innerHeight - rect.top + 6 : undefined,
      left,
      width,
      flipUp,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        !root.current?.contains(target) &&
        !listboxRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleScroll = (event: Event) => {
      if (
        listboxRef.current &&
        event.target instanceof Node &&
        listboxRef.current.contains(event.target)
      ) {
        return;
      }
      updatePosition();
    };
    document.addEventListener("pointerdown", dismissOutside);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, updatePosition]);

  function choose(index: number) {
    if (!options.length || !options[index]) return;
    const next = options[index].value;
    setCurrentValue(next);
    onChange(next);
    setActive(index);
    setOpen(false);
    button.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (isDisabled || !options.length) return;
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

  const portalTarget =
    root.current?.closest("dialog") ??
    (typeof document !== "undefined" ? document.body : null);

  const flipUp = menuPos?.flipUp ?? false;
  const listboxStyle: CSSProperties | undefined = menuPos
    ? {
        position: "fixed",
        left: menuPos.left,
        width: menuPos.width,
        ...(menuPos.top !== undefined ? { top: menuPos.top } : {}),
        ...(menuPos.bottom !== undefined ? { bottom: menuPos.bottom } : {}),
      }
    : undefined;

  return (
    <div ref={root} className={`animated-select relative min-w-0 ${className}`}>
      <input type="hidden" name={name} value={currentValue} />
      <m.button
        ref={button}
        type="button"
        disabled={isDisabled}
        className="secondary w-full min-w-0 max-w-full justify-between px-3 text-[13px] font-medium"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={
          open && options.length ? `${id}-option-${active}` : undefined
        }
        role="combobox"
        onClick={() => {
          if (isDisabled || !options.length) return;
          setActive(selected);
          setOpen((current) => !current);
        }}
        onKeyDown={onKeyDown}
      >
        <span className="min-w-0 flex-1 truncate text-start">
          {options[selected]?.label ?? placeholder}
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={`shrink-0 text-muted transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </m.button>
      {portalTarget
        ? createPortal(
            <AnimatePresence initial={false}>
              {open && options.length > 0 && menuPos && (
                <m.div
                  ref={listboxRef}
                  id={id}
                  role="listbox"
                  aria-label={label}
                  style={listboxStyle}
                  className="animated-select-listbox z-50 grid max-h-60 gap-1 overflow-y-auto rounded-control border border-border-strong bg-shell p-1.5"
                  initial={
                    reducedMotion
                      ? false
                      : { opacity: 0, y: flipUp ? 4 : -4 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={{
                    opacity: 0,
                    y: reducedMotion ? 0 : flipUp ? 3 : -3,
                  }}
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
            </AnimatePresence>,
            portalTarget,
          )
        : null}
    </div>
  );
}
