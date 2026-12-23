import { badRequest, route } from "@/lib/api";
import { closeAgentBrowser, isAgentBrowserOpen } from "@/lib/agent/browser";

export const GET = route(async () => Response.json({ open: isAgentBrowserOpen() }));

export const POST = route(async (req: Request) => {
  const { action } = (await req.json()) as { action?: string };
  if (action === "close") {
    await closeAgentBrowser();
    return Response.json({ open: false });
  }
  return badRequest("Unknown action.");
}, "Couldn't open the browser. Is Chrome installed?");
