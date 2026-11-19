import { cookies } from "next/headers";
import Link from "next/link";
import { AuthLanguageProvider } from "@/components/AuthLanguage";
import { SocialSignIn } from "@/components/SocialSignIn";
import { AUTH_LOCALE_COOKIE, authLocale } from "@/lib/auth-copy";
import { connectReturnPath } from "@/lib/connect-return";
import { ConnectSignIn } from "../ui";

export default async function ConnectSignInPage({ searchParams }: { searchParams: Promise<{ next?:string }> }) {
  const { next } = await searchParams;
  const jar = await cookies();
  return <AuthLanguageProvider initialLocale={authLocale(jar.get(AUTH_LOCALE_COOKIE)?.value)}>
    <ConnectSignIn><SocialSignIn returnTo={connectReturnPath(next)} /></ConnectSignIn>
    <Link className="sr-only" href="/">ForroVivo</Link>
  </AuthLanguageProvider>;
}
