import Image from "next/image";

export function AdminOrderProductPhoto({ src, title, size = 48 }: { src?: string; title: string; size?: number }) {
  const style = { width: size, height: size };
  const frame = "flex shrink-0 items-center justify-center rounded-md border border-ink/10 bg-paper-2";
  return src
    ? <span className={frame} style={style}><Image src={src} alt="" unoptimized={src.startsWith("/api/")} width={size} height={size} className="h-full w-full rounded-md object-contain p-0.5" /></span>
    : <span className={`${frame} text-xs font-semibold text-ink/60`} aria-hidden="true" style={style}>{title.trim().slice(0, 1).toUpperCase()}</span>;
}
