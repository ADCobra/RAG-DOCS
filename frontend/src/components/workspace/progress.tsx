import { jobT } from "@/store/types/chatTypes";

/** How far a background review is. */
function Progress({ job: { state, done, total, found } }: { job: jobT }) {
  const started = state === "running" && total > 0;
  return (
    <div className="space-y-4">
      <h2 className="display text-3xl">{started ? "Reading every clause" : "Waiting to start"}</h2>
      <progress
        aria-label="Review progress"
        max={total || 1}
        value={started ? done : 0}
        className="h-3 w-full appearance-none overflow-hidden rounded-full bg-desk [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-desk [&::-webkit-progress-value]:bg-primary [&::-webkit-progress-value]:transition-[width]"
      />
      <p role="status">
        {started
          ? `${done} of ${total} steps done. ${found} ${found === 1 ? "point" : "points"} noted so far.`
          : "Your contract is next in line."}
      </p>
      <p className="text-sm text-muted-foreground">
        You can use the other tabs, or close this page and come back. The review carries on.
      </p>
    </div>
  );
}

export default Progress;
