// One description of a report. The screen, PDF, Excel and CSV are all drawn from it.
export type ColType = "text" | "money" | "date" | "int";
export type Column = { label: string; type?: ColType; width?: number };
export type Cell = string | number | null;
export type Section =
  | { kind: "facts"; title: string; rows: { label: string; value: string; type?: "money" | "text"; strong?: boolean }[] }
  | { kind: "table"; title: string; columns: Column[]; rows: Cell[][]; totals?: Cell[]; empty?: string }
  | { kind: "bars"; title: string; rows: { label: string; value: string }[] }
  | { kind: "compare"; title: string; series: [string, string]; rows: { label: string; a: number; b: number }[] }
  | { kind: "note"; title: string; text: string };
export type ReportDoc = { title: string; period: string; building: string; address?: string | null; fileName: string; landscape?: boolean; sections: Section[]; signatory?: { name: string | null; title: string | null } | null };
