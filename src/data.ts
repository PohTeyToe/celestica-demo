// Loads the saved SEC subset from disk (Node only). Types and ratios live in model.ts.
import { readFileSync } from "node:fs";
import type { Dataset } from "./model.ts";

export * from "./model.ts";

export const DATA_PATH = new URL("../data/sec-subset.json", import.meta.url);

export function loadDataset(path: URL | string = DATA_PATH): Dataset {
  return JSON.parse(readFileSync(path, "utf8"));
}
