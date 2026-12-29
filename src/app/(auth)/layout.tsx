import { MiniTower } from "@/components/elevation";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col justify-center bg-paper px-6 py-10 sm:px-12"><div className="mx-auto w-full max-w-sm"><div className="mb-8 flex items-center gap-3 text-navy"><MiniTower /><div><p className="text-xl font-bold leading-tight">Chessboard Society</p><p className="text-mute">Society accounts</p></div></div>{children}</div></div>
      <Facade />
    </main>
  );
}
/** The building at dusk: 14 floors, four flats each, some windows lit. Decoration only. */
function Facade() {
  const lit = new Set([2, 5, 6, 11, 13, 16, 20, 23, 25, 30, 31, 34, 38, 41, 44, 47, 49, 52, 54]);
  return (
    <div aria-hidden className="hidden items-end justify-center bg-navy2 lg:flex">
      <svg viewBox="0 0 300 640" className="h-[88vh] w-auto"><rect x="120" y="14" width="60" height="26" fill="#1c3a66" /><rect x="40" y="40" width="220" height="600" fill="#1c3a66" /><rect x="32" y="36" width="236" height="7" fill="#2a4d80" />
        {Array.from({ length: 56 }, (_, i) => { const f = Math.floor(i / 4), c = i % 4, x = 56 + c * 50, y = 56 + f * 41; return <g key={i}><rect x={x} y={y} width="36" height="25" fill={lit.has(i) ? "#f9dc92" : "#0f2748"} /><rect x={x - 3} y={y + 25} width="42" height="3" fill="#2a4d80" /><path d={`M${x + 18} ${y}v25`} stroke="#1c3a66" strokeWidth="1.5" /></g>; })}
        <rect x="134" y="628" width="32" height="12" fill="#f9dc92" /></svg>
    </div>
  );
}
