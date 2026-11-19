import { redirect } from "next/navigation";
import { requireAccount } from "./session";
import { RequestError } from "./http";
import { connectReturnPath } from "./connect-return";

/** Preserve only an allowlisted Connect destination while establishing a session. */
export async function requireConnectPage(next: string) {
  try { return await requireAccount(); }
  catch (error) {
    if (error instanceof RequestError && [401,403,404,409].includes(error.status)) {
      redirect(`/connect/sign-in?next=${encodeURIComponent(connectReturnPath(next))}`);
    }
    throw error;
  }
}
