"use client";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { inr, inrShort } from "@/lib/money";

const C = ["#1F5FA8", "#C46A1B"], axis = { fontSize: 13, fill: "#56637a" };
type Row = { label: string } & Record<string, number | string>;
type Series = { key: string; name: string };

function Tip({ active, payload, label, series }: { active?: boolean; payload?: readonly { dataKey?: unknown; value?: unknown }[]; label?: unknown; series: Series[] }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-md border border-rule2 bg-paper px-3 py-2 shadow-md"><p className="font-semibold">{String(label)}</p>{series.map((s, i) => <p key={s.key} className="flex items-center gap-2"><span className="size-2.5 rounded-[2px]" style={{ background: C[i] }} />{s.name}<b className="num ml-auto pl-4 font-semibold">{inr(Number(payload.find((p) => p.dataKey === s.key)?.value ?? 0).toFixed(2))}</b></p>)}</div>;
}
/** Bars for two amounts side by side, or a line for one balance over time. The same numbers are in the table below. */
export function MoneyChart({ data, series, kind = "bar", title }: { data: Row[]; series: Series[]; kind?: "bar" | "line"; title: string }) {
  const shared = <><CartesianGrid vertical={false} stroke="#dde2e9" /><XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "#b9c2ce" }} /><YAxis tick={axis} tickLine={false} axisLine={false} width={58} tickFormatter={(v) => inrShort(Number(v))} /></>;
  const tip = (p: { active?: boolean; payload?: readonly { dataKey?: unknown; value?: unknown }[]; label?: unknown }) => <Tip {...p} series={series} />;
  return (
    <figure>
      {series.length > 1 && <figcaption className="mb-2 flex gap-4">{series.map((s, i) => <span key={s.key} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[2px]" style={{ background: C[i] }} />{s.name}</span>)}</figcaption>}
      <div className="h-56" role="img" aria-label={title}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 520, height: 224 }}>
          {kind === "bar"
            ? <BarChart data={data} barGap={2} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>{shared}<Tooltip content={tip} cursor={{ fill: "#f4f6f9" }} />{series.map((s, i) => <Bar key={s.key} dataKey={s.key} fill={C[i]} maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}</BarChart>
            : <LineChart data={data} margin={{ top: 6, right: 10, left: 0, bottom: 0 }}>{shared}<Tooltip content={tip} />{series.map((s, i) => <Line key={s.key} dataKey={s.key} stroke={C[i]} strokeWidth={2} dot={{ r: 4, fill: C[i], stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 5 }} isAnimationActive={false} />)}</LineChart>}
        </ResponsiveContainer>
      </div>
      <details className="mt-2"><summary className="link inline text-sm">See the numbers</summary><table className="tbl mt-2"><thead><tr><th>Month</th>{series.map((s) => <th key={s.key} className="r">{s.name}</th>)}</tr></thead><tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td>{series.map((s) => <td key={s.key} className="r">{inr(Number(d[s.key]).toFixed(2))}</td>)}</tr>)}</tbody></table></details>
    </figure>
  );
}
/** Expense categories: one measure, one colour, value at the end of each bar. */
export function RankBars({ rows }: { rows: { name: string; total: string }[] }) {
  const max = Math.max(...rows.map((r) => Number(r.total)), 1), sum = rows.reduce((t, r) => t + Number(r.total), 0);
  return <ul className="grid gap-2.5">{rows.map((r) => <li key={r.name} title={`${r.name}: ${inr(r.total)}, ${Math.round((Number(r.total) / sum) * 100)}% of expenses`}><div className="flex justify-between gap-3"><span>{r.name}</span><span className="num font-medium">{inr(r.total)}</span></div><div className="mt-1 h-2.5 bg-wash"><div className="h-full rounded-r-[4px] bg-adv" style={{ width: `${Math.max((Number(r.total) / max) * 100, 0.5)}%` }} /></div></li>)}</ul>;
}
