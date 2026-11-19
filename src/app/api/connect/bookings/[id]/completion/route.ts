import { connectWrite } from "@/lib/connect-proxy";
export async function POST(request: Request, { params }: { params: Promise<{ id:string }> }) {
  const { id } = await params;
  return connectWrite(request,"completion",id);
}
