import Link from "next/link";
import { waitlistConfig } from "@/lib/waitlist/server";

export const metadata = { title: "Waitlist privacy | Rezlee" };

export default function Page() {
  const { contact } = waitlistConfig();
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-14">
      <Link href="/">← Back to Rezlee</Link>
      <h1 className="text-3xl font-semibold">Your privacy matters</h1>
      <p>
        The launch waitlist is closed. If you signed up, we use your registration
        details to manage your reserved membership and email preferences.
        You can unsubscribe from marketing emails at any time.
      </p>
      <p>
        We do not sell your personal information. We work with trusted service
        providers to run the website, store registrations and deliver emails.
        Some information may be processed outside Canada.
      </p>
      <p>
        We keep information needed to manage your registration, honour any
        eligible reservation, respect your communication choices and meet
        applicable legal obligations. You can request access, correction or
        deletion. Deleting reservation information may affect our ability to
        recognise your offer.
      </p>
      <p>
        Your advertising measurement choices are separate from your membership. Review the{" "}
        <Link href="/privacy" className="underline">Privacy Policy</Link>{" "}
        for more about our data practices and your choices.
      </p>
      <p>
        Questions or privacy requests?{" "}
        {contact ? <a className="underline" href={"mailto:" + contact}>{contact}</a> : <Link href="/contact" className="underline">Contact Rezlee</Link>}.
      </p>
      <p className="text-sm text-muted-foreground">Updated November 29, 2026.</p>
    </main>
  );
}
