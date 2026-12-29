import type { InverterDriver } from "../core/types";
import { growattSpf } from "./growatt-spf";

/** Every inverter the page knows. config.json picks one by its id. */
export const drivers: InverterDriver[] = [growattSpf];
