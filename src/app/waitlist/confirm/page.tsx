import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Waitlist update | Rezlee",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default function Page() {
  return (
    <main className="mx-auto min-h-screen max-w-lg space-y-5 px-6 py-16">
      <p className="font-semibold text-primary">REZLEE · FOUNDING MEMBERS</p>
      <h1 className="text-3xl font-semibold">No confirmation needed.</h1>
      <p>
        Rezlee is available to download. If you reserved a founding membership,
        use your original email address when you create your account.
      </p>
      <Link href="/download" className="inline-block underline">
        Download Rezlee
      </Link>
    </main>
  );
}
