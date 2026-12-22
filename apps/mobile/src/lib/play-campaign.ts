// Never persist a raw referrer, click ID, or arbitrary query parameter.
export function playCampaign(raw: string): string | null {
  if (!raw || raw.length > 2048) return null;
  const params = new URLSearchParams(raw);
  const single = (key: string) => {
    const values = params.getAll(key);
    return values.length === 1 ? values[0] : null;
  };
  if (single("utm_source") !== "meta" || single("utm_medium") !== "paid_social") return null;
  const name = single("utm_campaign");
  return name === "ca_bills_android" || name === "ca_bills_ios" ? name : null;
}
