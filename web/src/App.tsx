import { useCallback, useEffect, useMemo, useState } from "react";
import { ago, useEvery } from "./core";
import type { Site, System } from "./core/config";
import { describe, levelsOf, toState, withDefaults } from "./core/state";
import { HereContext, type Live } from "./core/system";
import { pages as every } from "./pages";

/* The address after the #: a page, or a system and a page, as in #workshop/totals. */
function useAddress(site: Site, pages: typeof every) {
  const read = () => {
    const parts = location.hash.slice(1).split("/"), system = site.systems.find(s => s.config.id === parts[0]);
    return { system: system ?? site.systems[0]!, page: pages.find(p => p.id === parts[system ? 1 : 0])?.id };
  };
  const [address, setAddress] = useState(read);
  useEffect(() => { const go = () => setAddress(read()); addEventListener("hashchange", go); return () => removeEventListener("hashchange", go); }, []);
  const go = (system: System, page: string) => { location.hash = system === site.systems[0] ? page : `${system.config.id}/${page}`; };
  return { ...address, go };
}

export function App({ site }: { site: Site }) {
  const chosen = useMemo(() => site.config.pages ? site.config.pages.flatMap(id => every.find(p => p.id === id) ?? []) : every, [site]);
  const { system, page, go } = useAddress(site, chosen);
  return <Shell key={system.config.id} site={site} system={system} pages={chosen.filter(p => p.shown?.(system) ?? true)} wanted={page} go={go} />;
}

function Shell({ site, system, pages, wanted, go }: { site: Site; system: System; pages: typeof every; wanted: string | undefined; go(system: System, page: string): void }) {
  const [live, setLive] = useState<Live | null>(null), [failed, setFailed] = useState(false);
  const page = pages.find(p => p.id === wanted) ?? pages[0]!, { driver, source, config, gridVolts } = system;
  const fail = useCallback((error: unknown) => { console.error(error); setFailed(true); }, []);

  useEvery(15, () => {
    Promise.all([source.latest(), source.average("batteryPower", 900)]).then(([raw, steady]) => {
      const latest = withDefaults(raw, driver.defaults, config.defaults), has = raw.readings.loadPower != null;
      const state = has ? toState(latest.readings, steady, gridVolts.out) : null;
      const d = state && describe(state, driver, gridVolts.low);
      const stopped = latest.stopped, before = d && `The last ones said: ${d.headline.toLowerCase()}${state.charge == null ? "" : `, battery at ${state.charge}%`}.`;
      setFailed(false);
      setLive({ latest, state, levels: levelsOf(driver, latest.readings), next: stopped ? null : d?.next ?? null, idle: stopped || !d || d.idle,
        headline: !d ? "No readings" : stopped ? "Readings have stopped" : d.headline,
        why: !d ? "Nothing has arrived in the last few minutes." : stopped ? [before, config.stoppedHint].filter(Boolean).join(" ") : d.why });
    }).catch(fail);
  }, []);

  const s = live?.state, stopped = live?.latest.stopped, bad = failed || !!live && (stopped || !s?.gridUp);
  const badge = !live ? "" : !s ? "No readings" : stopped ? "Stopped" : `${s.charge == null ? "" : `${s.charge}%`}${s.gridUp ? "" : `${s.charge == null ? "G" : ", g"}rid out`}`;
  useEffect(() => {
    document.title = badge ? `${badge} · ${site.config.title}` : site.config.title;
    const icon = document.getElementById("icon") as HTMLLinkElement;
    icon.href = icon.href.replace(/%23\w{6}/, `%23${bad ? "ba271c" : "c0840c"}`);
  }, [badge, bad]);

  const View = page.View;
  return <HereContext value={{ site: site.config, clock: site.clock, system, live, fail }}>
    <div className="wrap">
      <header>
        <div className="brand">{site.config.title}</div>
        <nav role="tablist" aria-label="Pages">{pages.map(p => <button key={p.id} role="tab" aria-selected={p === page} onClick={() => go(system, p.id)}>{p.title}</button>)}</nav>
        {site.systems.length > 1 && <nav className="systems" aria-label="Inverters">{site.systems.map(x => <button key={x.config.id} aria-pressed={x === system} onClick={() => go(x, page.id)}>{x.config.name}</button>)}</nav>}
        {system.demo && <span className="demo">Demo, not real readings</span>}
        <div id="fresh" role="status" className={!live && !failed ? "" : failed || stopped ? "old" : "live"}>
          {failed ? "Cannot reach the readings" : !live ? "Loading" : stopped ? "Readings have stopped" : `Live, ${ago(live.latest.age ?? 0)}`}
        </div>
      </header>
      <main role="tabpanel" aria-label={page.title}><View /></main>
    </div>
  </HereContext>;
}
