import { Readable } from "node:stream";
import { createGzip } from "node:zlib";
import { NextResponse } from "next/server";
import { runThirtyInThirtyScreener } from "@/lib/thirtyInThirtyScreenerService";

export const dynamic = "force-dynamic";

function* serializeScan({ results, ...summary }: Awaited<ReturnType<typeof runThirtyInThirtyScreener>>) {
  yield Buffer.from(`${JSON.stringify(summary).slice(0, -1)},"results":[`);
  for (const [index, row] of results.entries()) {
    yield Buffer.from(`${index ? "," : ""}${JSON.stringify(row)}`);
  }
  yield Buffer.from("]}");
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const scan = await runThirtyInThirtyScreener(body.filters ?? body);
    const acceptsGzip = request.headers.get("accept-encoding")?.split(",").some(encoding => {
      const [name, ...parameters] = encoding.trim().toLowerCase().split(";");
      return name.trim() === "gzip" && !parameters.some(parameter => /^\s*q\s*=\s*0(?:\.0*)?\s*$/.test(parameter));
    });
    const headers = new Headers({ "content-type": "application/json; charset=utf-8", vary: "Accept-Encoding" });
    const rows = Readable.from(serializeScan(scan), { objectMode: false });
    if (acceptsGzip) headers.set("content-encoding", "gzip");
    const stream = acceptsGzip ? rows.compose(createGzip({ level: 1 })) : rows;
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "30 in 30 screener failed" }, { status: 500 });
  }
}
