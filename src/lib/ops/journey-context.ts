import { AsyncLocalStorage } from "node:async_hooks";
const key=Symbol.for("rezlee.launch.journey.scope");
type Scope={account?:string};
const shared=globalThis as typeof globalThis & {[key]:AsyncLocalStorage<Scope>};
export const scope=shared[key]??(shared[key]=new AsyncLocalStorage<Scope>());

export function verifiedJourneyAccount(id:string) {
  const current=scope.getStore();
  if(current) current.account=id;
}
