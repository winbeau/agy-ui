import { memo, useMemo } from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { useRowWindow } from "../useRowWindow";
import { columnName, columnWidths, isNumeric, type TableData } from "./table";

const ROW_HEIGHT = 28;
const CELL = "h-7 truncate border-e border-b px-2.5";

const Row = memo(function Row({ cells, index, columns, more }: { cells: string[]; index: number; columns: number; more: boolean }) {
  return (
    <tr aria-rowindex={index + 2} className="hover:bg-muted/50">
      <th scope="row" className={cn(CELL, "sticky start-0 z-10 bg-muted px-2 text-right font-normal tabular-nums text-muted-foreground")}>
        {index + 1}
      </th>
      {Array.from({ length: columns }, (_, column) => {
        const cell = cells[column] ?? "";
        return (
          <td key={column} title={cell.length > 12 ? cell : undefined} className={cn(CELL, isNumeric(cell) && "text-right tabular-nums")}>
            {cell}
          </td>
        );
      })}
      {more ? <td className={cn(CELL, "text-muted-foreground")}>…</td> : null}
    </tr>
  );
});

/** A read-only table with a sticky heading and row numbers. Only rows near the viewport render. */
export function DataGrid({ data, label }: { data: TableData; label: string }) {
  const t = useT();
  const { header, rows, columns, moreRows, moreColumns } = data;
  const widths = useMemo(() => columnWidths(data), [data]);
  const { ref, measure, start, end } = useRowWindow(rows.length, ROW_HEIGHT);
  const gutter = 24 + String(rows.length).length * 8;
  const total = widths.reduce((sum, width) => sum + width, gutter) + (moreColumns ? 40 : 0);
  const span = columns + 1 + (moreColumns ? 1 : 0);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={ref} onScroll={measure} tabIndex={0} aria-label={label} className="min-h-0 flex-1 overflow-auto outline-none">
        <table aria-rowcount={rows.length + 1} style={{ width: total }} className="table-fixed border-separate border-spacing-0 text-xs select-text">
          <colgroup>
            <col style={{ width: gutter }} />
            {widths.map((width, column) => (
              <col key={column} style={{ width }} />
            ))}
            {moreColumns ? <col style={{ width: 40 }} /> : null}
          </colgroup>
          <thead>
            <tr aria-rowindex={1}>
              <td className={cn(CELL, "sticky start-0 top-0 z-30 bg-muted")} />
              {Array.from({ length: columns }, (_, column) => (
                <th
                  key={column}
                  scope="col"
                  title={header?.[column]}
                  className={cn(CELL, "sticky top-0 z-20 bg-muted text-left font-semibold", !header && "text-center font-medium text-muted-foreground")}
                >
                  {header ? header[column] : columnName(column)}
                </th>
              ))}
              {moreColumns ? <th className={cn(CELL, "sticky top-0 z-20 bg-muted")}>…</th> : null}
            </tr>
          </thead>
          <tbody>
            {start > 0 ? (
              <tr aria-hidden style={{ height: start * ROW_HEIGHT }}>
                <td colSpan={span} />
              </tr>
            ) : null}
            {rows.slice(start, end).map((cells, offset) => (
              <Row key={start + offset} cells={cells} index={start + offset} columns={columns} more={moreColumns} />
            ))}
            {end < rows.length ? (
              <tr aria-hidden style={{ height: (rows.length - end) * ROW_HEIGHT }}>
                <td colSpan={span} />
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {moreRows ? <p className="shrink-0 border-t px-4 py-1.5 text-xs text-muted-foreground">{t("preview.firstRows", { n: rows.length })}</p> : null}
    </div>
  );
}
