// node --experimental-strip-types --test scripts/store-attribution.test.cjs
const assert = require("node:assert/strict");
const test = require("node:test");
const { patch } = require("../plugins/with-store-attribution.cjs");
const { playCampaign } = require("../src/lib/play-campaign.ts");
const ref = "utm_source=meta&utm_medium=paid_social&utm_campaign=ca_bills_android";
test("accepts verified campaign labels without forwarding extra parameters", () => {
  assert.equal(playCampaign(ref + "&fbclid=ignored"), "ca_bills_android");
  assert.equal(playCampaign(ref.replace("android", "ios")), "ca_bills_ios");
});
test("rejects ambiguous, unknown, malformed and organic data", () => {
  for (const value of ["", "%", ref + "&utm_source=meta", ref + "&utm_campaign=other",
    ref.replace("meta","other"), ref.replace("paid_social","organic"), ref + "x", "x".repeat(2049)]) {
    assert.equal(playCampaign(value), null);
  }
});
test("adds exactly one StoreKit registration and preserves the original delegate call", () => {
  const launch = "return super.application(application, didFinishLaunchingWithOptions: launchOptions)";
  const output = patch(launch);
  assert.equal(patch(output), output);
  assert.equal(output.split("updatePostbackConversionValue(0)").length, 2);
  assert.ok(output.endsWith(launch));
  assert.match(output, /if error == nil/);
  assert.throws(() => patch("unexpected"));
});
