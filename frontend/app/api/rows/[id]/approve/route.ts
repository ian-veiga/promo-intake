import { rowAction } from "@/lib/row-action";

export async function POST(request: Request, ctx: RouteContext<"/api/rows/[id]/approve">) {
  const { id } = await ctx.params;
  return rowAction(request, id, "approve");
}
