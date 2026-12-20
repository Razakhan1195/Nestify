import "server-only";
import { notFound, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { operatorAccess } from "@/lib/ops/auth";

export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const launchDay = process.env.REZLEE_LAUNCH_DATE || "2026-12-19";
export const ranges = {today:"Today", yesterday:"Yesterday", "7d":"Last 7 days", "30d":"Last 30 days", launch:"Since launch"};
export const views = {overview:"Overview", growth:"Growth", accounts:"Accounts", connections:"Connections & AI", reliability:"Reliability"};
export type View = keyof typeof views;
export type Scope = View | "account" | "search" | "store-import";

export async function auditFounder(scope:Scope, subject?:string) {
  const access=await operatorAccess();
  if(access.state==="forbidden" || access.state==="disabled") notFound();
  if(access.state!=="ready") redirect("/admin/access");
  const db=createAdminClient();
  const result=await db.from("rezlee_founder_access").insert({operator_id:access.userId,scope,subject_id:subject||null});
  if(result.error) throw new Error("Operator audit unavailable.");
  return db;
}
export const when = (value?:string|null) => value ? new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(value)) : "—";
export type Account={id:string;email:string|null;signed_at:string;confirmed_at:string|null;home_at:string|null;value_at:string|null;
 first_action:string|null;import_at:string|null;last_activity:string|null;blocker:string|null};
export type Provider={service:string;provider:string;accounts:number};
export type Incident={signal:string;message:string;created_at:string};
export type Store={platform:string;report_day:string;days:number;total:number|null;last_in_range:string|null};
export type Block=Provider & {kind:string;outcome:string;since:string};
export type Metrics={at:string;start:string;end:string;days:number;counts:{signups:number;confirmed:number;home:number;value:number;base:number;activated:number;imported:number};
 accounts:Account[]|null;matches:number;providers:Provider[]|null;incidents:Incident[]|null;blockers:Block[]|null;
 store:Store[]|null;work:Record<string,string|number|null>[]|null;ai:Record<string,string|number|null>[]|null;trend:{day:string;accounts:number}[]|null};
