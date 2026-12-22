import { Side } from "@/store/types/chatTypes";
import { SIDE_LABELS } from "./types";

function SideToggle({
  side,
  onChange,
  disabled,
}: {
  side: Side;
  onChange: (side: Side) => void;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="flex items-center gap-2 text-sm">
      <legend className="float-left mr-2 text-muted-foreground">I am the</legend>
      <div className="inline-flex rounded-md border p-0.5">
        {(Object.keys(SIDE_LABELS) as Side[]).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={side === value}
            onClick={() => onChange(value)}
            className={`rounded-sm px-3 py-1 ${
              side === value
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {SIDE_LABELS[value]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default SideToggle;
