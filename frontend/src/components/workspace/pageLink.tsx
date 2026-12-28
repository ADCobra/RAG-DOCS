/** A small button that opens a quote in the document viewer. */
function PageLink({ page, children, onClick }: { page?: number | null; children?: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="swipe rounded-sm text-sm font-semibold text-link underline decoration-2 underline-offset-4"
    >
      {children ?? (page ? `Show on page ${page}` : "Show in the document")}
    </button>
  );
}

export default PageLink;
