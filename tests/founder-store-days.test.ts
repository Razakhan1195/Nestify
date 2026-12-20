import assert from "node:assert/strict";
import test from "node:test";
import {parseStoreDays} from "../src/lib/ops/store-days";
test("store reports preserve a verified zero and reject duplicate or invalid dates",()=>{
 const rows=parseStoreDays("Date,New users\n2026-12-19,0","android","2026-12-19");
 assert.equal(rows[0].acquisitions,0);
 for(const body of ["2026-12-19,0\n2026-12-19,8","2026-02-31,8","2026-12-20,9","2026-12-19,-1","2026-12-19,4,Canada"]){
  assert.throws(()=>parseStoreDays("Date,New users\n"+body,"android","2026-12-19"));
 }
 assert.throws(()=>parseStoreDays("Date,Total Downloads\n2026-12-19,8","ios","2026-12-19"));
});
