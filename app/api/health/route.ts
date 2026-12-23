// Liveness: the process is up and able to answer HTTP. No dependency checks
// (those belong to /api/ready) — a slow Postgres/Redis must never make an
// orchestrator think this process itself is dead and restart it.
export async function GET() {
  return Response.json({ status: "ok", uptimeSeconds: Math.round(process.uptime()) });
}
