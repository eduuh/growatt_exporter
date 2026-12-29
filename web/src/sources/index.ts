import type { Clock } from "../core/time";
import type { BatteryDriver, InverterDriver, Source, SourceConfig } from "../core/types";
import { demo } from "./demo";
import { victoriaMetrics } from "./victoria-metrics";

export interface SourceContext {
  /** The "source" of the system in config.json. */
  options: SourceConfig;
  driver: InverterDriver;
  batteries: BatteryDriver | null;
  /** Add up inverters in parallel. */
  parallel?: boolean;
  clock: Clock;
  /** Volts below which the grid is out, and % from which the battery is full. */
  outVolts: number;
  fullAt: number;
}
export interface SourceKind {
  id: string;
  /** What setup calls it. */
  name: string;
  make(context: SourceContext): Source;
  /** For setup: the labels of every load series there now, by which to tell inverters apart. */
  find?(options: SourceConfig, driver: InverterDriver): Promise<Record<string, string>[]>;
}

/** Every kind of place readings can come from. config.json picks one by its id. */
export const sources: SourceKind[] = [victoriaMetrics, demo];
