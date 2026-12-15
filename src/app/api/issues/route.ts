// Extension-owned implementation; keep route configuration statically visible.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { GET, POST } from "@/extensions/issues/api/issues/route";
