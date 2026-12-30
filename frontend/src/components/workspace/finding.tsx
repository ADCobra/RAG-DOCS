import { findingT, placesOf, placeT } from "@/store/types/chatTypes";
import CopyButton from "../copyButton";
import PageLink from "./pageLink";
import { RiskTag } from "./tags";

/** One finding of a review. Anything passed as children, such as comments, goes below it. */
function Finding({
  finding: f,
  onShow,
  children,
}: {
  finding: findingT;
  onShow: (place: placeT) => void;
  children?: React.ReactNode;
}) {
  const places = placesOf(f);
  const linked = f.clause === "linked";
  return (
    <li className="space-y-3 rounded-lg border-2 bg-paper p-4 sm:p-5">
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
        <RiskTag risk={f.risk} />
        <span className="text-muted-foreground">
          {linked ? `${places.length} clauses, read together` : f.label}
        </span>
      </p>
      <h3 className="font-serif text-xl leading-snug font-medium">{f.title}</h3>
      <p>{f.why}</p>
      {f.suggestion && (
        <p>
          <strong>Ask for:</strong> {f.suggestion}
        </p>
      )}
      {places.length > 1 ? (
        <ol>
          {places.map((place) => (
            // The lines tie the quotes together, from the first to the last.
            <li
              key={place.quote}
              className="relative border-foreground pb-4 pl-6 before:absolute before:top-3 before:left-0 before:w-4 before:border-t-2 before:border-inherit after:absolute after:top-3 after:-bottom-3 after:left-0 after:border-l-2 after:border-inherit last:pb-0 last:after:hidden"
            >
              <blockquote className="line-clamp-3 font-serif leading-snug">{place.quote}</blockquote>
              <PageLink page={place.page} onClick={() => onShow(place)} />
            </li>
          ))}
        </ol>
      ) : (
        <PageLink page={f.page} onClick={() => onShow(places[0])} />
      )}
      {f.wording && (
        <details>
          <summary className="text-sm font-semibold">Fairer wording</summary>
          <blockquote className="my-3 rounded-md bg-low-soft px-4 py-3 font-serif text-[17px] leading-relaxed">
            {f.wording}
          </blockquote>
          <CopyButton text={f.wording} label="Copy wording" />
        </details>
      )}
      {children}
    </li>
  );
}

export default Finding;
