import { useState, type FormEvent, type ReactNode } from "react";
import { fill, holes, type Readings, type SiteConfig, type SystemConfig } from "../core";
import { makeSite } from "../core/config";
import { idFor, mine, putSystem, tellApart, type Found } from "../core/setup";
import { drivers } from "../drivers";
import { sources } from "../sources";
import { Facts, Panel } from "../components/ui";

const say = (error: unknown) => error instanceof Error ? error.message : String(error);
const leave = () => { history.scrollRestoration = "manual"; location.hash = ""; location.reload(); };
const zones = () => Intl.supportedValuesOf("timeZone");

/** Registers a site and its inverters: about the site, then an inverter at a time, then what to do with it. */
export function Setup({ config, local }: { config: SiteConfig | null; local: boolean }) {
  // The demo's systems are nobody's: start afresh from it.
  const real = config?.systems?.length && config.systems.some(s => s.source.type !== "demo") || local ? config : null;
  const [site, setSite] = useState<SiteConfig>(real ?? { title: "", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, systems: [] });
  const [step, setStep] = useState<"site" | "inverter" | "review">(real ? "review" : "site"), [editing, edit] = useState<SystemConfig | null>(null);
  const steps = [["site", "Site"], ["inverter", "Inverter"], ["review", "Finish"]] as const;
  return <div className="setup">
    <h1>{real ? `Set up ${site.title}` : "Set up your site"}</h1>
    <ol className="steps">{steps.map(([id, name], i) => <li key={id} aria-current={id === step ? "step" : undefined}><b>{i + 1}</b>{name}</li>)}</ol>
    {step === "site" && <About site={site} done={s => { setSite(s); setStep(s.systems.length ? "review" : "inverter"); }} />}
    {step === "inverter" && <Inverter key={editing?.id ?? "new"} site={site} system={editing} back={() => setStep(site.systems.length ? "review" : "site")} done={s => { setSite(s); setStep("review"); }} />}
    {step === "review" && <Review site={site} changed={site !== real} local={local} change={setSite} about={() => setStep("site")} open={s => { edit(s); setStep("inverter"); }} />}
  </div>;
}

function Field({ name, note, children }: { name: string; note?: ReactNode; children: ReactNode }) {
  return <label className="field"><span>{name}</span>{children}{note && <small>{note}</small>}</label>;
}
const number = (text: string) => text.trim() === "" ? undefined : Number(text);

function About({ site, done }: { site: SiteConfig; done(site: SiteConfig): void }) {
  const [error, setError] = useState("");
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), text = (k: string) => String(f.get(k) ?? "").trim(), lat = number(text("lat")), lon = number(text("lon")), perKwh = number(text("price"));
    try {
      Intl.DateTimeFormat("en", { timeZone: text("zone") });
      const { place: _, tariff: __, ...rest } = site;
      done({ ...rest, title: text("title"), timeZone: text("zone"), ...lat != null && lon != null ? { place: [lat, lon] } : {}, ...perKwh != null ? { tariff: { symbol: text("symbol"), perKwh } } : {} });
    } catch { setError(`"${text("zone")}" is not a time zone. It looks like Africa/Nairobi.`); }
  };
  return <Panel title="About the site"><form onSubmit={submit}>
    <Field name="Name of the site"><input name="title" required defaultValue={site.title} placeholder="Home" /></Field>
    <Field name="Time zone"><input name="zone" required list="zones" defaultValue={site.timeZone} /></Field>
    <datalist id="zones">{zones().map(z => <option key={z} value={z} />)}</datalist>
    <div className="pair">
      <Field name="Latitude" note="Optional. Shades the night on the charts."><input name="lat" type="number" step="any" min="-90" max="90" defaultValue={site.place?.[0]} placeholder="-1.29" /></Field>
      <Field name="Longitude"><input name="lon" type="number" step="any" min="-180" max="180" defaultValue={site.place?.[1]} placeholder="36.82" /></Field>
    </div>
    <div className="pair">
      <Field name="Price of a kWh from the grid" note="Optional. Shows what was saved."><input name="price" type="number" step="any" min="0" defaultValue={site.tariff?.perKwh} /></Field>
      <Field name="Currency"><input name="symbol" defaultValue={site.tariff?.symbol} placeholder="KSh" /></Field>
    </div>
    {error && <p className="problem" role="alert">{error}</p>}
    <p className="buttons"><button className="main">Next</button></p>
  </form></Panel>;
}

/* Asked for only when the inverter does not report them. */
const ASK: [id: string, name: string, note?: string][] = [["capacity", "Battery size, kWh", "For how long the battery will last."], ["toGridAt", "Moves to the grid at, %"], ["backAt", "Goes back to the battery at, %"], ["offAt", "Switches off at, %"]];
interface Checked { found: Found[]; readings: Readings | null }

function Inverter({ site, system, back, done }: { site: SiteConfig; system: SystemConfig | null; back(): void; done(site: SiteConfig): void }) {
  const [name, setName] = useState(system?.name ?? ""), [make, setMake] = useState(system?.driver ?? drivers[0]!.id), [type, setType] = useState(system?.source.type ?? sources[0]!.id), [url, setUrl] = useState(String(system?.source.url ?? ""));
  const [chosen, choose] = useState<Found | null>(null), [checked, setChecked] = useState<Checked | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [own, setOwn] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(system?.defaults ?? {}).map(([k, v]) => [k, String(v)]))), [since, setSince] = useState(system?.since ?? "");
  const driver = drivers.find(d => d.id === make)!, kind = sources.find(s => s.id === type)!;

  const build = (f: Found | null): SystemConfig => {
    const id = system?.id ?? idFor(name, site.systems.map(s => s.id)), { match: old, ...source } = system?.source.type === type ? system.source : { type, match: undefined };
    const { parallel, defaults, since: _, ...rest } = system ?? {} as Partial<SystemConfig>, match = f ? f.match : old, given = Object.entries(own).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)]);
    if (url.trim()) source.url = url.trim(); else delete source.url;
    if (type === "demo" && source.seed == null) source.seed = site.systems.length + 1;
    return { ...rest, id, name: name.trim(), driver: make, source: { ...source, ...match && Object.keys(match).length ? { match } : {} }, ...(f ? f.parallel : parallel) ? { parallel: true } : {}, ...since ? { since } : {}, ...given.length ? { defaults: Object.fromEntries(given) } : {} };
  };
  const forget = () => { setChecked(null); choose(null); setError(""); };
  const read = async (found: Found[], f: Found | null) => {
    const one = makeSite({ ...site, systems: [build(f)] }).systems[0]!;
    setChecked({ found, readings: (await one.source.latest()).readings });
  };
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (e) { setError(say(e)); } finally { setBusy(false); } };
  const look = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const found = kind.find ? tellApart(await kind.find({ type, ...url.trim() ? { url: url.trim() } : {} }, driver), driver.parallelLabel) : [];
      const old = system?.source.match, same = found.find(f => JSON.stringify(f.match) === JSON.stringify(old ?? {})) ?? (found.length === 1 ? found[0]! : null);
      choose(same);
      if (kind.find && !same) setChecked({ found, readings: null }); else await read(found, same);
    });
  };
  const save = () => { try { const next = putSystem(site, build(chosen), checked?.found); makeSite(next); done(next); } catch (e) { setError(say(e)); } };

  const values = checked?.readings, rows = driver.readings.filter(([, text]) => values && holes(text).some(id => values[id] != null)), silent = driver.readings.filter(r => !rows.includes(r)).map(r => r[0]);
  const nothing = checked && kind.find && !checked.found.length, ask = values ? ASK.filter(([id]) => values[id] == null) : [];
  return <Panel title={system ? `Change ${system.name}` : site.systems.length ? "Add another inverter" : "Your inverter"}><form onSubmit={look}>
    <Field name="Name" note="What the page calls it. The place is best, such as House or Workshop."><input required value={name} onChange={e => setName(e.target.value)} placeholder="House" /></Field>
    <Field name="Make"><select value={make} onChange={e => { setMake(e.target.value); forget(); }}>{drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
    <Field name="Where its readings are kept"><select value={type} onChange={e => { setType(e.target.value); forget(); }}>{sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    {type !== "demo" && <Field name="Address of the store" note="Leave empty when the store is served with this page, at api/v1/."><input value={url} onChange={e => { setUrl(e.target.value); forget(); }} placeholder="api/v1/" /></Field>}
    <p className="buttons"><button type="button" onClick={back}>Back</button><button className={checked && !nothing ? "" : "main"} disabled={busy || !name.trim()}>{busy ? "Looking" : checked ? "Look again" : "Find its readings"}</button></p>
  </form>
  <div aria-live="polite">
    {nothing && <p className="problem">There are no {driver.name} readings in that store now. Something has to put them there first, such as Solar Assistant and an MQTT exporter.</p>}
    {checked && checked.found.length > 1 && <fieldset><legend>There are {checked.found.length} inverters in that store. Which one is this?</legend>{checked.found.map(f => {
      const text = Object.entries(f.match).map(([k, v]) => v ? `The one with ${k} "${v}"` : `The one with no ${k} label`).join(", ");
      return <label key={text} className="pick"><input type="radio" name="which" checked={chosen === f} disabled={busy} onChange={() => { choose(f); void run(() => read(checked.found, f)); }} />{text}</label>;
    })}</fieldset>}
    {values && !nothing && <>
      <h2>Its readings now</h2>
      <Facts rows={rows.map(([label, text]) => [label, fill(text, values)])} />
      {silent.length > 0 && <p className="note">Not reported: {silent.join(", ")}. The page leaves out what needs them.</p>}
      {chosen?.parallel && <p className="note">These are several inverters in parallel. Their power is added up.</p>}
      <h2 style={{ marginTop: 18 }}>Optional</h2>
      {ask.length > 0 && <div className="pair">{ask.map(([id, label, note]) => <Field key={id} name={label} note={note}><input type="number" step="any" min="0" value={own[id] ?? (driver.defaults?.[id] != null ? String(driver.defaults[id]) : "")} onChange={e => setOwn({ ...own, [id]: e.target.value })} /></Field>)}</div>}
      <Field name="First full day of readings" note="Totals start here. Empty: 60 days ago."><input type="date" value={since} onChange={e => setSince(e.target.value)} /></Field>
      <p className="buttons"><button type="button" className="main" disabled={busy} onClick={save}>{system ? "Keep the changes" : "Add it"}</button></p>
    </>}
    {error && <p className="problem" role="alert">{error}</p>}
  </div></Panel>;
}

function Review({ site, changed, local, change, about, open }: { site: SiteConfig; changed: boolean; local: boolean; change(site: SiteConfig): void; about(): void; open(system: SystemConfig | null): void }) {
  const text = JSON.stringify(site, null, 2) + "\n", [copied, setCopied] = useState(false), empty = !site.systems.length;
  return <div className="stack">
    <Panel title={site.title} side={<button onClick={about}>Edit site</button>}>
      <Facts rows={[["Time zone", site.timeZone], ["Place", site.place?.join(", ") ?? "–"], ["Price of a kWh", site.tariff ? `${site.tariff.symbol} ${site.tariff.perKwh}` : "–"]]} />
    </Panel>
    <Panel title={site.systems.length === 1 ? "1 inverter" : `${site.systems.length} inverters`} side={<button className={empty ? "main" : ""} onClick={() => open(null)}>Add an inverter</button>}>
      {empty ? <p className="note">None yet.</p> : <Facts rows={site.systems.map(s => [<>{s.name} <span className="unit">{drivers.find(d => d.id === s.driver)?.name}</span></>,
        <><button aria-label={`Edit ${s.name}`} onClick={() => open(s)}>Edit</button><button aria-label={`Remove ${s.name}`} onClick={() => change({ ...site, systems: site.systems.filter(x => x !== s) })}>Remove</button></>])} />}
      {site.systems.length > 1 && <p className="note">The site opens on All, with a button for each inverter.</p>}
    </Panel>
    <Panel title="Use it">
      <p className="note" style={{ marginTop: 0 }}>This saves it in this browser only, so you can try it. For everybody, download <code>config.json</code> and put it next to the page's files, in place of the one there.</p>
      <p className="buttons">
        <button className="main" disabled={empty || !changed} onClick={() => { mine.write(site); leave(); }}>Use in this browser</button>
        <button disabled={empty} onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = "config.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }}>Download config.json</button>
        {navigator.clipboard && <button disabled={empty} onClick={() => { void navigator.clipboard.writeText(text).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy"}</button>}
        {local && <button onClick={() => { mine.clear(); leave(); }}>Drop this browser's setup</button>}
      </p>
      <details><summary>See config.json</summary><pre>{text}</pre></details>
    </Panel>
  </div>;
}
