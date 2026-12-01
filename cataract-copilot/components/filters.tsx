"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function FilterBar({ options }: { options: { key: string; label: string; values: { value: string; label: string }[] }[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(sp.toString());
    if (v) next.set(k, v);
    else next.delete(k);
    router.push(`${path}?${next.toString()}`);
  };
  const stalled = sp.get("stalled") === "1";
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      {options.map((o) => (
        <select key={o.key} className="input w-auto min-w-[170px]" value={sp.get(o.key) ?? ""} onChange={(e) => set(o.key, e.target.value)} aria-label={o.label}>
          <option value="">All {o.label.toLowerCase()}</option>
          {o.values.map((v) => (
            <option key={v.value} value={v.value}>
              {v.label}
            </option>
          ))}
        </select>
      ))}
      <button type="button" onClick={() => set("stalled", stalled ? "" : "1")} className={stalled ? "btn-primary" : "btn-secondary"}>
        {stalled ? "✓ " : ""}Stalled only
      </button>
      {sp.toString() && (
        <button type="button" className="btn-ghost" onClick={() => router.push(path)}>
          Clear filters
        </button>
      )}
    </div>
  );
}
