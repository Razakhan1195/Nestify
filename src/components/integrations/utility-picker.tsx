"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";

const normalize = (value: string) =>
  value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("en-CA").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

type Props = { customerCode: string; userIdentifier: string; customerFacing: boolean };

export function UtilityPicker({ customerCode, userIdentifier, customerFacing }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [counts, setCounts] = useState({ total: 0, visible: 0 });
  const [delayed, setDelayed] = useState(false);

  useEffect(() => {
    const root = host.current;
    if (!root) return;
    const words = normalize(query).split(" ").filter(Boolean);
    function update() {
      if (!root) return;
      let total = 0;
      let visible = 0;
      // Enhance the live list in place. EZGB owns consent, form submission and redirects.
      for (const tile of root.querySelectorAll<HTMLElement>(".utilitySelector[data-utility]")) {
        const name = tile.querySelector(".h4")?.textContent?.trim();
        if (!name) continue;
        const label = normalize(name);
        const internal = customerFacing && label === "simulator";
        const matches = !internal && words.every(word => label.includes(word));
        tile.toggleAttribute("data-rezlee-hidden", !matches);
        if (!internal) total++;
        if (matches) visible++;
        if (tile.tagName === "DIV" && tile.hasAttribute("onclick") &&
            !tile.querySelector('button, a[href], input:not([type="hidden"])')) {
          tile.setAttribute("role", "button");
          tile.tabIndex = 0;
          tile.setAttribute("aria-label", name);
        }
      }
      setCounts(last => last.total === total && last.visible === visible ? last : { total, visible });
    }
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [query, customerFacing]);

  useEffect(() => {
    if (counts.total) return;
    const timer = window.setTimeout(() => setDelayed(true), 10000);
    return () => window.clearTimeout(timer);
  }, [counts.total]);

  function clearSearch() {
    setQuery("");
    field.current?.focus();
  }

  return <section aria-label="Utility directory" className="rz-directory">
    {counts.total > 0 && <div className="rz-utility-search">
      <label htmlFor="utility-query">Find your utility</label>
      <div className="rz-utility-field">
        <Search size={19} aria-hidden="true" />
        <input id="utility-query" ref={field} type="search" autoComplete="off"
          placeholder="Search by utility name" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button type="button" aria-label="Clear search" onClick={clearSearch}><X size={17} aria-hidden="true" /></button>}
      </div>
    </div>}
    {!counts.total && <div className="rz-utility-status" role="status">
      {delayed ? <>The utility list is taking longer to load. <button type="button" onClick={() => location.reload()}>Try again</button></> : "Loading utilities…"}
    </div>}
    <div id="cmdButton" ref={host} {...{ customercode: customerCode, useridentifier: userIdentifier }}
      onKeyDown={event => {
        const target = event.target;
        if (!(target instanceof HTMLElement) || !target.matches('.utilitySelector[role="button"]') ||
            event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        target.click();
      }} />
    <span className="sr-only" role="status">{counts.total && query ? `${counts.visible} matching utilities` : ""}</span>
    {counts.total > 0 && counts.visible === 0 && <div className="rz-utility-empty">
      <strong>No matching utilities</strong>
      <p>Try a shorter name. You can also enter a bill manually in Rezlee.</p>
      <button type="button" onClick={clearSearch}>Show all utilities</button>
    </div>}
    <Script src="https://button.screamingpower.ca/guest/cmdButton.js" strategy="afterInteractive" onError={() => setDelayed(true)} />
  </section>;
}
