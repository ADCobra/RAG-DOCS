import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** A few choices side by side, one of them on. */
function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  const bar = useRef<HTMLDivElement>(null);

  // On a phone the bar is wider than the screen, so bring the chosen one into sight.
  useEffect(() => {
    const chosen = bar.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!chosen) return;
    bar.current!.scrollTo({
      left: chosen.offsetLeft - (bar.current!.clientWidth - chosen.offsetWidth) / 2,
      behavior: "smooth",
    });
  }, [value]);

  return (
    <div
      ref={bar}
      role="group"
      aria-label={label}
      className={cn("relative inline-flex max-w-full overflow-x-auto rounded-full bg-desk p-1 [scrollbar-width:none]", className)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className="flex-1 rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-60 aria-pressed:bg-paper aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_rgb(27_25_48/0.18)]"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export default Segmented;
