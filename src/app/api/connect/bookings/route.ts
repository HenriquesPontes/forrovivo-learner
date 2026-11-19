import { connectRead, connectWrite } from "@/lib/connect-proxy";
export const dynamic = "force-dynamic";
export async function GET() { return connectRead("bookings"); }
export async function POST(request: Request) { return connectWrite(request,"book"); }
