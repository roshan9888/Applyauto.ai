import { badRequest, route } from "@/lib/api";
import { importJobRows, type ImportRowInput } from "@/lib/jobs/ingest";

export const POST = route(async (req: Request) => {
  const body = (await req.json()) as { urls?: string[]; source?: "paste" | "csv" };
  const urls = (body.urls ?? []).map((u) => (typeof u === "string" ? u.trim() : "")).filter(Boolean);
  if (!urls.length) return badRequest("Paste at least one job link.");
  if (urls.length > 10) return badRequest("Import up to 10 links at a time.");
  const source: ImportRowInput["source"] = body.source === "csv" ? "csv" : "paste";
  const rows: ImportRowInput[] = urls.map((rawUrl, i) => ({ rowNo: i + 1, source, rawUrl }));
  const results = await importJobRows(rows);
  return Response.json({ requestId: results[0]?.requestId ?? null, rows: results });
}, "We couldn't import those job links.");
