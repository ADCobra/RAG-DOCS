/** A small button that opens a quote in the document viewer. */
function PageLink({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-sm font-semibold text-primary underline underline-offset-2 hover:no-underline"
    >
      {children}
    </button>
  );
}

export default PageLink;
