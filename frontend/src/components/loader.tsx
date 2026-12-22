import { Loader2 } from "lucide-react";

function Loader({ label = "Loading" }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex h-full min-h-40 w-full items-center justify-center gap-2 text-sm text-muted-foreground"
    >
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label}
    </div>
  );
}

export default Loader;
