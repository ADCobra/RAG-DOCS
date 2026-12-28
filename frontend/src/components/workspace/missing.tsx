import { reviewT } from "@/store/types/chatTypes";

function Missing({ missing }: { missing: reviewT["missing"] }) {
  const important = missing.filter((m) => m.why);
  const others = missing.filter((m) => !m.why);
  if (!missing.length) return null;
  return (
    <section className="rounded-lg border-2 border-dashed border-input p-4 sm:p-5">
      <h3 className="font-serif text-xl font-medium">Missing from this contract</h3>
      {important.length > 0 && (
        <ul className="mt-3 space-y-3">
          {important.map((m) => (
            <li key={m.label}>
              <strong>{m.label}.</strong> {m.why}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          Also not mentioned: {others.map((m) => m.label).join(", ")}.
        </p>
      )}
    </section>
  );
}

export default Missing;
