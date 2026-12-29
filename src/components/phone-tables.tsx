"use client";
import { useEffect } from "react";

/** On a phone each table row is shown as a card (see globals.css). This gives every cell its column's name. */
export function PhoneTables() {
  useEffect(() => {
    const label = () => {
      for (const table of document.querySelectorAll<HTMLTableElement>("table.tbl")) {
        const heads = [...(table.tHead?.rows[0]?.cells ?? [])].map((h) => h.textContent?.trim() ?? "");
        for (const row of table.querySelectorAll<HTMLTableRowElement>("tbody tr, tfoot tr")) {
          let at = 0;
          for (const cell of row.cells) {
            const name = cell.colSpan > 1 ? "" : (heads[at] ?? "");
            if (cell.dataset.th !== name) cell.dataset.th = name;
            at += cell.colSpan;
          }
        }
      }
    };
    label();
    // Pages change without a full reload, so new rows are named as they appear.
    const watch = new MutationObserver(label);
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, []);
  return null;
}
