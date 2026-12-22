/** Shown while the Projects or Parts page's code arrives: the board band's colours, so nothing flashes white. */
export default function BandLoading() {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-bench" role="status">
      <div className="h-72 bg-mask" />
      <span className="sr-only">Opening WireLab…</span>
    </div>
  );
}
