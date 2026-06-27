import { closeSession, listSessions } from "@/lib/terminal/session-registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Terminal session registry, read by the dock on mount to restore the
 * authoritative set of open sessions (live + ended-with-history) after a
 * refresh, and written via DELETE to cancel a session — including an ended one
 * that has no live socket to send a close frame through.
 */
export async function GET(): Promise<Response> {
  return Response.json(listSessions());
}

export async function DELETE(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return new Response("Missing id", { status: 400 });
  closeSession(id);
  return Response.json({ ok: true });
}
