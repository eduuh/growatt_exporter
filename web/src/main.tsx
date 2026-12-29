import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { fetchConfig, makeSite, type Site } from "./core/config";
import { mine } from "./core/setup";
import type { SiteConfig } from "./core/types";
import { Setup } from "./pages/Setup";
import "./styles.css";

const atSetup = () => location.hash === "#setup";

function Root({ config, local, site, error }: { config: SiteConfig | null; local: boolean; site: Site | null; error: string }) {
  const [setup, setSetup] = useState(atSetup);
  useEffect(() => { const go = () => setSetup(atSetup()); addEventListener("hashchange", go); return () => removeEventListener("hashchange", go); }, []);
  if (site && !setup) return <App site={site} local={local} />;
  return <div className="wrap">
    <header><div className="brand">{config?.title || "Solar"}</div>{site && <nav><button onClick={() => { location.hash = ""; }}>Back to the site</button></nav>}</header>
    {error && <section className="panel failed"><h2>The page could not start</h2><p>{error}</p></section>}
    <main><Setup config={config} local={local} /></main>
  </div>;
}

async function start() {
  const own = mine.read();
  let config = own, site: Site | null = null, error = "";
  try {
    config ??= await fetchConfig();
    if (config?.systems?.length) site = makeSite(config);
  } catch (e) { console.error(e); error = e instanceof Error ? e.message : String(e); }
  return <Root config={config} local={own != null} site={site} error={error} />;
}
const root = createRoot(document.getElementById("root")!);
void start().then(page => root.render(<StrictMode>{page}</StrictMode>));
