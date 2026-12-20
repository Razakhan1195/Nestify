import { channel } from "node:diagnostics_channel";
import { after } from "next/server";
import { vendorHosts, vendorOutcome, type Vendor } from "./vendor-classification";
import { createAdminClient } from "../supabase/admin";

const started = new WeakMap<object, { vendor: Vendor; time: number }>();
let installed = false;

export function installVendorMonitoring() {
  if (installed) return;
  installed = true;
  const hosts = vendorHosts(process.env);
  channel("undici:request:create").subscribe(value => {
    const { request } = value as { request?: { origin?: string } };
    if (!request || typeof request.origin !== "string") return;
    const vendor = hosts.get(request.origin);
    if (vendor) started.set(request, { vendor, time: performance.now() });
  });
  function finish(request: object | undefined, status?: number) {
    if (!request) return;
    const measurement = started.get(request);
    if (!measurement) return;
    started.delete(request);
    const ms = Math.min(600000, Math.max(0, Math.round(performance.now() - measurement.time)));
    try {
      after(async () => {
        try {
          const result = await createAdminClient().rpc("rezlee_monitor_vendor", {
            p_vendor: measurement.vendor, p_outcome: vendorOutcome(status), p_ms: ms,
          });
          if (result.error) console.warn("[launch-monitor] vendor counter unavailable");
        } catch { console.warn("[launch-monitor] vendor counter unavailable"); }
      });
    } catch { /* Build-time and detached callbacks may lack a request lifecycle. */ }
  }
  channel("undici:request:headers").subscribe(value => {
    const event = value as { request?: object; response?: { statusCode: number } };
    finish(event.request, event.response?.statusCode);
  });
  channel("undici:request:error").subscribe(value => finish((value as { request?: object }).request));
}
