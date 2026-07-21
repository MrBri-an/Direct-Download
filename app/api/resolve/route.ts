import { handleResolveRequest } from "@/lib/resolver/handler.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleResolveRequest(request);
}
