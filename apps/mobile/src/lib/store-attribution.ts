import { Platform } from "react-native";
import * as Application from "expo-application";
import { supabase } from "./supabase";
import { playCampaign } from "./play-campaign";

// A recent Play install followed by a new account, not a download counter.
// No SDK identifiers, personal data or installation timestamps leave the device.
export async function recordStoreSignup(userId: string, createdAt: string) {
  if (Platform.OS !== "android" || Application.applicationId !== "com.rezlee.app") return;
  const created = Date.parse(createdAt);
  const week = 7 * 24 * 60 * 60 * 1000;
  if (!Number.isFinite(created) || Math.abs(Date.now() - created) > week) return;
  const installed = (await Application.getInstallationTimeAsync()).getTime();
  if (!Number.isFinite(installed) || created < installed || created - installed > week) return;
  const campaign = playCampaign(await Application.getInstallReferrerAsync());
  if (!campaign) return;
  // Verify the active session again after the asynchronous Play call.
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== userId) return;
  await supabase.rpc("record_play_signup_v1", { campaign_name: campaign, expected_user: userId });
}
