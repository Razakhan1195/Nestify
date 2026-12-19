import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { RezleeLogo } from "@/components/brand/rezlee-logo";
import { EzgbBrowserStart } from "@/components/integrations/ezgb-browser-bridge";
import { UtilityPicker } from "@/components/integrations/utility-picker";
import { ezgbCustomerCode, ezgbPublicBaseUrl, validEzgbUserIdentifier } from "@/lib/ezgb/guest";
import "./picker.css";

export const metadata: Metadata = {
  title: "Choose your utility",
};

export default async function EzgbAuthorizePage({ searchParams }: {
  searchParams: Promise<{ u?: string }>;
}) {
  const userIdentifier = (await searchParams).u?.trim() ?? "";
  const valid = validEzgbUserIdentifier(userIdentifier);
  if (valid) {
    const registeredOrigin = ezgbPublicBaseUrl();
    if ((await headers()).get("host") !== new URL(registeredOrigin).host) {
      // Redirect before saving the mobile return marker in the browser.
      redirect(registeredOrigin + "/integrations/ezgb/authorize?u=" + encodeURIComponent(userIdentifier));
    }
  }
  return (
    <main className="rz-utility">
      <div className="rz-utility-shell">
        <EzgbBrowserStart />
        <header className="rz-utility-brand"><RezleeLogo /></header>
        <h1>{valid ? "Choose your utility" : "Open this connection from Rezlee"}</h1>
        {valid ? <>
          <p className="rz-utility-intro">Sign in with your utility to choose which bills and usage data to share with Rezlee through Green Button.</p>
          <UtilityPicker customerCode={ezgbCustomerCode()} userIdentifier={userIdentifier} customerFacing={process.env.VERCEL_ENV === "production"} />
          <details className="rz-utility-help">
            <summary>What happens after I choose my utility?</summary>
            <p>Review the access and sharing period on your utility’s site. After approving, keep the page open until it returns to Rezlee. Available bills may take a few minutes to arrive.</p>
            <p>Already approved but closed the page? Return to your utility in Rezlee and choose “Already approved sharing? Check connection.”</p>
          </details>
        </> : <p className="rz-utility-intro">Return to Bills in the app, choose your utility and start the connection again.</p>}
      </div>
    </main>
  );
}
