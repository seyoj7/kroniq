import { handle } from "../../backend/handlers";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = (request: Request) => handle(request);
