// Accept one daily, all-territory total per calendar day. Reject totals, dimension splits and duplicates.
export function parseStoreDays(csv:string, platform:"ios"|"android", today:string) {
 const lines=csv.replace(/^\uFEFF/,"").trim().split(/\r?\n/).filter(line=>line.trim());
 if(lines.length<2||lines.length>3700) throw Error("Include a header and up to 3,699 daily totals.");
 const cells=(row:string)=>row.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c=>c.trim().replace(/^"(.*)"$/,"$1").trim());
 const header=cells(lines.shift()!).map(c=>c.toLowerCase());
 const keys=platform==="ios"?["first time downloads","first-time downloads"]:["new users"];
 if(header.length!==2 || !["date","report date"].includes(header[0]) || !keys.includes(header[1]))
   throw Error("Use Date and the selected store metric as the two column headers.");
 const seen=new Set<string>();
 return lines.map(row=>{
   const [day,amount,...extra]=cells(row);
   if(extra.length || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0,10)!==day || day>today || seen.has(day))
     throw Error("Use unique calendar dates in YYYY-MM-DD format through today.");
   if(!/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(amount||"") || Number(amount.replaceAll(",",""))>2147483647)
     throw Error("Each day needs a nonnegative whole-number store total.");
   seen.add(day);
   return {platform,report_day:day,acquisitions:Number(amount.replaceAll(",","")),observed_at:new Date().toISOString()};
 });
}
