import { notFound, redirect } from "next/navigation";
import { LearnerLanguage } from "@/components/LearnerLanguage";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { authLocale } from "@/lib/auth-copy";
import { requireConnectPage } from "@/lib/connect-page";
import { isConnectBookingId } from "@/lib/connect-return";
import { ConnectBookingDetail } from "../../ui";

export default async function ConnectBookingPage({ params }: { params: Promise<{ id:string }> }) {
  const { id } = await params;
  if (!isConnectBookingId(id)) notFound();
  if (id !== id.toLowerCase()) redirect(`/connect/bookings/${id.toLowerCase()}`);
  const { account, scope } = await requireConnectPage(`/connect/bookings/${id}`);
  return <LearnerLanguage initialLocale={authLocale(account.appLanguage)}><div className="learner-world">
    <SiteHeader signedIn /><ConnectBookingDetail key={`${scope}:${id}`} id={id} scope={scope} /><SiteFooter />
  </div></LearnerLanguage>;
}
