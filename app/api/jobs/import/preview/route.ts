import { badRequest, route } from "@/lib/api";
import { parseJobUrlCsv } from "@/lib/jobs/csv";

// Syntax-only preview: parses and validates rows, no network call and nothing persisted.
// The candidate confirms before any row is actually fetched (see /api/jobs/import).
export const POST = route(async (req: Request) => {
  const { csv } = (await req.json()) as { csv?: string };
  if (!csv?.trim()) return badRequest("That CSV file looks empty.");
  const rows = parseJobUrlCsv(csv, 10);
  if (!rows.length) return badRequest("No URL column found. Add a header named “url”, or put one link per row.");
  return Response.json({ rows });
}, "We couldn't read that CSV file.");
