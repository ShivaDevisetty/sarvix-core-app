import { ExportQuery } from "@/contract/cashflow";
import { xlsx } from "@/lib/xlsx";
import { authedRoute } from "@/modules/auth/server/route";
import { q } from "@/modules/cashflow/server/http";
import { exportRows, toCsv } from "@/modules/cashflow/server/reports";

/** Downloads transactions, budgets or debts as CSV or Excel. */
export const GET = authedRoute(async ({ user, db, url }) => {
  const query = q(ExportQuery, url);
  const rows = await exportRows(db, user.id, query);
  const name = `sarvix-${query.kind}-${new Date().toISOString().slice(0, 10)}`;
  if (query.format === "xlsx") {
    return new Response(xlsx(query.kind, rows) as BodyInit, {
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${name}.xlsx"`,
        "cache-control": "no-store",
      },
    });
  }
  return new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}.csv"`,
      "cache-control": "no-store",
    },
  });
});
