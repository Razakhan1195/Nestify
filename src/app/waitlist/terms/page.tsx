import Link from "next/link";
export const metadata = { title: "Founding member offer | Rezlee" };
export default function Page() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-14">
      <Link href="/">← Rezlee</Link>
      <h1 className="text-3xl font-semibold">The founding 10,000</h1>
      <p>
        This offer is closed. Existing reservations were allocated in signup order,
        one per email address.
      </p>
      <p>
        Create your Rezlee account using your waitlist email to claim
        your reserved membership. Your reservation is personal and
        non-transferable. Lifetime means for as long as Rezlee operates the app;
        it is not a guarantee that the service will operate indefinitely.
      </p>
      <p>
        The offer covers your app membership. It does not pay your utility
        bills, purchases or third-party services you separately choose. No
        subscription fee will be charged for the reserved membership.
      </p>
      <p>
        You can unsubscribe from launch emails without losing an existing
        reservation.
      </p>
      <p className="text-sm text-muted-foreground">Updated November 29, 2026.</p>
      <a href="/waitlist/privacy">Waitlist privacy →</a>
    </main>
  );
}
