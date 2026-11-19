import { connectRead } from "@/lib/connect-proxy";
export const dynamic = "force-dynamic";
export async function GET() { return connectRead("offers"); }
