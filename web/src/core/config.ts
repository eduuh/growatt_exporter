import { drivers } from "../drivers";
import { batteryDrivers } from "../drivers/batteries";
import { sources } from "../sources";
import { makeClock, now, type Clock } from "./time";
import type { BatteryDriver, InverterDriver, SiteConfig, Source, SystemConfig } from "./types";

/** One inverter, ready to use. */
export interface System {
  config: SystemConfig;
  driver: InverterDriver;
  batteries: BatteryDriver | null;
  source: Source;
  demo: boolean;
  since: number;
  fullAt: number;
  gridVolts: { out: number; low: number };
  /** Whether a day, given by its midnight, has wrong times. */
  wrongClock: [number, number][];
}
export interface Site { config: SiteConfig; clock: Clock; systems: System[] }

function pick<T extends { id: string }>(list: T[], id: unknown, what: string, where: string): T {
  const found = list.find(x => x.id === id);
  if (!found) throw new Error(`${where}: there is no ${what} "${id}". There is: ${list.map(x => x.id).join(", ")}.`);
  return found;
}

/** Whether two systems would read some of the same series, and so each show the average of both. */
export function overlap(a: SystemConfig, b: SystemConfig): boolean {
  const from = (s: SystemConfig) => JSON.stringify([s.source.type, s.source.url || "api/v1/", drivers.find(d => d.id === s.driver)?.metrics.loadPower]);
  const x = a.source.match ?? {}, y = b.source.match ?? {};
  return a.source.type !== "demo" && from(a) === from(b) && !Object.keys(x).some(k => k in y && x[k] !== y[k]);
}

export function makeSite(config: SiteConfig): Site {
  if (!config?.timeZone) throw new Error("config.json needs a timeZone, such as Africa/Nairobi.");
  if (!config.systems?.length) throw new Error("config.json needs at least one entry in systems.");
  const clock = makeClock(config.timeZone, config.locale);
  const ids = new Set(["all", "setup"]);
  const systems = config.systems.map((c, i): System => {
    const where = `config.json, system "${c.id}"`;
    if (!/^[\w-]+$/.test(c.id ?? "") || ids.has(c.id)) throw new Error(`${where}: every system needs its own id, of letters, digits and dashes, and not "all" or "setup".`);
    ids.add(c.id);
    const driver = pick(drivers, c.driver, "driver", where);
    const batteries = c.batteries ? pick(batteryDrivers, c.batteries, "battery driver", where) : null;
    const gridVolts = c.gridVolts ?? { out: 50, low: 200 }, fullAt = c.fullAt ?? 97;
    const kind = pick(sources, c.source?.type, "source", where);
    const other = config.systems.slice(0, i).find(o => overlap(o, c));
    if (other) throw new Error(`${where}: it reads the same series as "${other.id}". Give each a "match" in its source, with labels that tell them apart.`);
    return {
      config: c, driver, batteries, gridVolts, fullAt, demo: kind.id === "demo",
      source: kind.make({ options: c.source, driver, batteries, clock, parallel: c.parallel, outVolts: gridVolts.out, fullAt }),
      since: c.since ? clock.parse(c.since) : clock.addDays(now(), -59),
      wrongClock: (c.wrongClock ?? []).map(([a, b]) => [clock.parse(a), clock.parse(b)]),
    };
  });
  return { config, clock, systems };
}

/** The site's own config.json. null: it has none yet. */
export async function fetchConfig(): Promise<SiteConfig | null> {
  const r = await fetch("config.json", { cache: "no-cache" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`config.json: ${r.status}`);
  return r.json();
}
