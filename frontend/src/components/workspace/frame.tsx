import { cn } from "@/lib/utils";

/** The rounded sheet that an open contract sits in. On phones it fills the screen. */
function Frame({ className, ...props }: React.ComponentProps<"main">) {
  return (
    <main
      className={cn(
        "flex min-h-0 min-w-0 flex-1 overflow-hidden border-t-2 bg-background md:rounded-xl md:border-2",
        className,
      )}
      {...props}
    />
  );
}

export default Frame;
