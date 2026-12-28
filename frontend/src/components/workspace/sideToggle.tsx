import { Side } from "@/store/types/chatTypes";
import Segmented from "../ui/segmented";

function SideToggle({
  side,
  labels,
  onChange,
  disabled,
}: {
  side: Side;
  labels: Record<Side, string>;
  onChange: (side: Side) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span aria-hidden className="text-muted-foreground">
        I am the
      </span>
      <Segmented
        label="I am the"
        options={[
          { value: "customer", label: labels.customer },
          { value: "supplier", label: labels.supplier },
        ]}
        value={side}
        onChange={onChange}
        disabled={disabled}
      />
    </div>
  );
}

export default SideToggle;
