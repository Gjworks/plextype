// Extension-owned implementation; keep route configuration statically visible.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { POST } from "@/extensions/issues/api/issues/[id]/comments/route";
