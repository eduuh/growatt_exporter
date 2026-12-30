/* What the setup page works out, apart from how it looks. */
import { overlap } from "./config";
import type { SiteConfig, SystemConfig } from "./types";

/* A site set up in this browser. The page has no login, so it can never write the config.json
   that everybody gets: that file is put in place by whoever runs the site. */
const KEY = "solar-site";
export const mine = {
  read(): SiteConfig | null { try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; } },
  write(config: SiteConfig) { localStorage.setItem(KEY, JSON.stringify(config)); },
  clear() { localStorage.removeItem(KEY); },
};

/** An inverter found in a store: the labels that pick it out, and whether it is several in parallel. */
export interface Found { match: Record<string, string>; parallel: boolean }

/* These change when a pod or an address does, so they are the last choice. */
const UNSTEADY = ["instance", "pod", "container_id", "endpoint"];

/** Sorts load series into inverters, by as few labels as will do. Those that differ only in `parallelLabel` are one. */
export function tellApart(series: Record<string, string>[], parallelLabel?: string): Found[] {
  const groups = new Map<string, { labels: Record<string, string>; count: number }>();
  for (const s of series) {
    const labels = Object.fromEntries(Object.entries(s).filter(([k]) => k !== "__name__" && k !== parallelLabel).sort(([a], [b]) => a < b ? -1 : 1));
    const key = JSON.stringify(labels), g = groups.get(key);
    if (g) g.count++; else groups.set(key, { labels, count: 1 });
  }
  const all = [...groups.values()], value = (g: (typeof all)[number], k: string) => g.labels[k] ?? "", kinds = (k: string) => new Set(all.map(g => value(g, k))).size;
  const keys = [...new Set(all.flatMap(g => Object.keys(g.labels)))].filter(k => kinds(k) > 1).sort((a, b) => +UNSTEADY.includes(a) - +UNSTEADY.includes(b));
  const one = keys.find(k => kinds(k) === all.length), use = one ? [one] : keys;
  return all.map(g => ({ match: Object.fromEntries(use.map(k => [k, value(g, k)])), parallel: g.count > 1 }));
}

export function idFor(name: string, taken: string[]): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "inverter", no = new Set([...taken, "all", "setup", "now", "charts", "totals", "batteries", "inverter"]);
  if (!no.has(base)) return base;
  for (let i = 2; ; i++) if (!no.has(`${base}-${i}`)) return `${base}-${i}`;
}

const fits = (match: Record<string, string> = {}, f: Found) => Object.entries(f.match).every(([k, v]) => match[k] === v);

/** The site with this system added, or changed when it is there already. One that until now read
    everything in the store is given the labels of what is left, or it would mix the two. */
export function putSystem(config: SiteConfig, system: SystemConfig, found: Found[] = []): SiteConfig {
  const others = config.systems.filter(s => s.id !== system.id);
  const kept = others.map(s => {
    if (!overlap(s, system)) return s;
    // It was told which one it is, and this is the same one.
    if (found.length > 1 && found.some(f => fits(s.source.match, f))) throw new Error(`"${s.name}" is that inverter already. Choose the other one.`);
    const left = found.filter(f => !fits(system.source.match, f) && !others.some(o => o !== s && fits(o.source.match, f)));
    if (left.length !== 1) throw new Error(found.length > 1 ? `"${s.name}" reads this whole store. Edit it first and choose which inverter it is.`
      : `These are the readings that "${s.name}" already shows. For a second inverter, whatever collects its readings must give them a label of their own, such as site="${system.id}".`);
    return { ...s, source: { ...s.source, match: { ...s.source.match, ...left[0]!.match } } };
  });
  const systems = config.systems.some(s => s.id === system.id) ? config.systems.map(s => s.id === system.id ? system : kept.find(k => k.id === s.id)!) : [...kept, system];
  return { ...config, systems };
}
