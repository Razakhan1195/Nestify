import { strict as assert } from "node:assert";
import { test } from "node:test";
import { vendorHosts,vendorOutcome } from "../src/lib/ops/vendor-classification";
test("only exact configured vendor origins are counted",()=>{
 const hosts=vendorHosts({DECK_BASE_URL:"https://api.deck.co/v2"});
 assert.equal(hosts.get("https://api.deck.co"),"Deck");
 assert.equal(hosts.get("https://api.deck.co.example.com"),undefined);
 assert.equal(hosts.get("https://auth.rezlee.com"),undefined);
});
test("separate upstream throttles, authentication and network failures",()=>{
 assert.deepEqual([200,401,403,429,503,400,undefined].map(vendorOutcome),["success","authorization","authorization","rate_limited","upstream_5xx","other_4xx","network"]);
});
