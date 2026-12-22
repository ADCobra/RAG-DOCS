import { changeT } from "@/store/types/chatTypes";

/** Tracked changes: removed words struck through, added words underlined. */
function WordDiff({ words }: { words: changeT["words"] }) {
  return (
    <p className="font-contract text-[15px] leading-relaxed">
      {words.map(({ op, text }, i) => (
        <span key={i}>
          {op === "removed" ? (
            <del className="bg-high-soft text-high decoration-1">{text}</del>
          ) : op === "added" ? (
            <ins className="bg-low-soft text-low decoration-1 underline-offset-2">
              {text}
            </ins>
          ) : (
            text
          )}{" "}
        </span>
      ))}
    </p>
  );
}

export default WordDiff;
