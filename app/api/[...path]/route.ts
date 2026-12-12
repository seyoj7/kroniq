import { handle } from "../../../backend/handlers";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };
export async function GET(request: Request, context: Context) {
  return handle(request, (await context.params).path);
}
export const POST = GET;
