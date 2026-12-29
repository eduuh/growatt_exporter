# Adding an inverter

A driver says where an inverter's readings are kept and what its settings are. It does not read the inverter: something else must already put the readings in the store, such as Solar Assistant, `growatt_exporter` or a script of your own.

SRNE is the example here. **The metric names and levels in it are examples, not checked against an SRNE.** Replace them with the names in your store. In VictoriaMetrics, `{__name__=~"srne_.+"}` lists them.

## 1. Write the driver

`src/drivers/srne.ts`:

```ts
import type { InverterDriver } from "../core/types";

export const srne: InverterDriver = {
  id: "srne",
  name: "SRNE",
  metrics: {
    loadPower: "srne_load_watts",
    solarPower: "srne_pv_watts",
    gridPower: "srne_grid_watts",
    gridVolts: "srne_grid_volts",
    // This page has the battery above zero while charging. Turn it round if yours is the other way.
    batteryPower: { metric: "srne_battery_watts", scale: -1 },
    batteryVolts: "srne_battery_volts",
    charge: "srne_battery_soc",
    outputVolts: "srne_output_volts",
    temperature: "srne_temperature",
    // Any name of your own works too, for the lists below.
    busVolts: "srne_bus_volts",
  },
  energy: {
    // Counters in kWh. These two are in Wh.
    used: { metric: "srne_load_wh_total", scale: 0.001 },
    solar: { metric: "srne_pv_wh_total", scale: 0.001 },
  },
  // The Inverter page: {reading|unit|decimals}
  readings: [
    ["Load", "{loadPower|W|0}"],
    ["Grid", "{gridVolts|V|1}"],
    ["Internal bus", "{busVolts|V|0}"],
  ],
  settings: [],
  // Charges at which it changes over, marked on the battery bar.
  levels: () => [{ name: "Moves to grid", at: 25, colour: "grid" }],
};
```

Only `loadPower` is required. Leave out what the inverter does not report, and the parts of the page that need it are left out too.

If the inverter is read through Solar Assistant, its metrics have the same names for every make. Start from those, as `growatt-spf.ts` does: `...solarAssistant`.

## 2. List it

In `src/drivers/index.ts`:

```ts
export const drivers: InverterDriver[] = [growattSpf, srne];
```

`npm test` now checks it too: every reading it shows must be one it has.

## 3. Use it

In `config.json`, by itself or next to another inverter:

```json
{ "id": "srne", "name": "SRNE", "driver": "srne", "source": { "type": "victoria-metrics" }, "defaults": { "capacity": 5.1 } }
```

`capacity`, in kWh, is needed for "Full in about 2 hours". Give it in `defaults` if the inverter does not report it.

## Two inverters of the same make

Give a metric its labels: `"srne_load_watts{inverter=\"2\"}"`. Make the driver with a function if you need several: `const srne = (n: number): InverterDriver => ({ id: `srne-${n}`, ... })`.

## What the numbers must be

| Reading | Meaning |
|---|---|
| `loadPower`, `solarPower`, `gridPower` | W, never below zero |
| `batteryPower`, `batteryAmps` | above zero while charging |
| `charge`, `offAt`, `toGridAt`, `backAt` | %, from 0 to 100 |
| `gridVolts` | below 50 V counts as a power cut; change that with `gridVolts` in `config.json` |
| `energy` | counters that only rise, or start again from 0 |

## Things a driver can add

- `heartbeat`: a counter of messages. When it stops, the page says so, even if the store still repeats the last reading.
- `notes`: sentences about an odd state. `growatt-spf.ts` explains when the inverter is putting the grid first.
- `defaults`: values to use until the inverter reports its own.
