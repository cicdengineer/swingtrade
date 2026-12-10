import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { isAutomatedPaperTrade } from "@/lib/paperTrade";
import { closePaperTrade, listPaperTrades } from "@/lib/paperTradeStore";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const forbidden = () => fail("Administrator access required.", 403);
const validId = (id: unknown): id is string => typeof id === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[48][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
const validPrice = (price: unknown): price is number =>
  typeof price === "number" && Number.isFinite(price) && price > 0 && price <= 1_000_000_000;

export async function GET(request: Request) {
  if (!(await getServerSession(authOptions))?.isAdmin) return forbidden();
  try {
    return NextResponse.json({ trades: await listPaperTrades(new URL(request.url).searchParams.get("strategy") === "early-volume" ? "early-volume" : "stoch98") });
  } catch (error) {
    console.error("Could not load paper trades", error);
    return fail("Could not load paper trades.", 500);
  }
}

export async function PATCH(request: Request) {
  if (!(await getServerSession(authOptions))?.isAdmin) return forbidden();
  const body = await request.json().catch(() => null);
  if (!validId(body?.id) || !validPrice(body.exitPrice)) return fail("Enter a valid simulated exit price.", 400);
  if (isAutomatedPaperTrade(body.id)) return fail("This position uses automatic exits.", 409);
  try {
    await closePaperTrade(body.id, body.exitPrice);
    const trades = await listPaperTrades();
    if (!trades.some(trade => trade.id === body.id)) return fail("Paper trade not found.", 404);
    return NextResponse.json({ trades });
  } catch (error) {
    console.error("Could not close paper trade", error);
    return fail("Could not close the paper trade.", 500);
  }
}
