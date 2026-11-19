import { LearnerLanguage } from "@/components/LearnerLanguage";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { authLocale } from "@/lib/auth-copy";
import { requireConnectPage } from "@/lib/connect-page";
import { ConnectHome } from "./ui";

export default async function ConnectPage() {
  const { account, scope } = await requireConnectPage("/connect");
  return <LearnerLanguage initialLocale={authLocale(account.appLanguage)}><div className="learner-world">
    <SiteHeader signedIn /><ConnectHome key={scope} scope={scope} /><SiteFooter />
  </div></LearnerLanguage>;
}
