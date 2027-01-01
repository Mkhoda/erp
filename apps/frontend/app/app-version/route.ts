export const dynamic = "force-dynamic";

/** The build this server is running. Open pages compare it with their own (lib/appUpdate.ts). */
export function GET() {
  return Response.json({ version: process.env.APP_BUILD_ID }, { headers: { "Cache-Control": "no-store" } });
}
