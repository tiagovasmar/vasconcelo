/** One box per unit up to six. The adjacent counter always shows the full total. */
export function CartBasket({ count, added = 0 }: { count: number; added?: number }) {
  const visible = Math.min(6, count);
  const columns = visible <= 3 ? 2 : 3;
  return (
    <svg viewBox="0 0 72 72" width="72" height="72" fill="none" aria-hidden="true" strokeLinejoin="round" strokeLinecap="round" data-boxes={visible}>
      {Array.from({ length: visible }, (_, i) => {
        const row = Math.floor(i / columns);
        const width = columns === 2 ? 19 : 14;
        const inRow = Math.min(columns, visible - row * columns);
        const x = 40 + (i % columns - (inRow - 1) / 2) * width;
        const y = 40 - row * width;
        return <g key={i} transform={`translate(${x} ${y}) scale(${width/20})`}>
          <g className={i >= visible - added ? "cart-parcel" : undefined} stroke="#593721" strokeWidth="1.4">
            <path fill="#ffcc6b" d="M-10-6 0-10 10-6V6L0 10-10 6Z"/>
            <path fill="#c57d29" d="M0-2 10-6V6L0 10Z"/>
            <path fill="#ffeead" d="M-10-6 0-10 10-6 0-2Z"/>
            <path fill="#fff9d8" stroke="none" d="m-6-7 3-1 9 4v6L3 3v-6Z"/>
          </g>
        </g>;
      })}
      <g stroke="currentColor" strokeWidth="4">
        <path d="M4 23h9l7 27h37l8-19H15"/>
        <path d="m22 50-2 4q-2 4 3 4h33" strokeWidth="3"/>
        <circle cx="26" cy="65" r="4.2" fill="currentColor" stroke="none"/>
        <circle cx="52" cy="65" r="4.2" fill="currentColor" stroke="none"/>
      </g>
    </svg>
  );
}
