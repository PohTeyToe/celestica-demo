// The example accounts on the first screen. Celestica first; then companies whose 10-K names
// Celestica (EDGAR full-text search, 10-Ks filed 2025 to 2026); then one per ATS market.
import type { Segment } from "./edgar.ts";

// segment: our pick for the examples, since SEC industry codes file Mercury and Enphase under generic electronics.
export type Example = { ticker: string; cik: number; name: string; shortName: string; fullName?: string; why: string; segment?: Segment };
export const EXAMPLES: Example[] = [
  { ticker: "CLS", name: "Celestica", shortName: "Celestica", cik: 1030894, why: "Celestica" },
  { ticker: "LAZR", name: "Luminar", fullName: "Luminar Technologies", shortName: "Luminar", cik: 1758057, why: "10-K names Celestica" },
  { ticker: "ANET", name: "Arista Networks", shortName: "Arista", cik: 1596532, why: "CCS: networking" },
  { ticker: "MRCY", name: "Mercury Systems", shortName: "Mercury", cik: 1049521, why: "ATS: A&D", segment: { code: "ATS", label: "ATS: Aerospace and Defense" } },
  { ticker: "FORM", name: "FormFactor", shortName: "FormFactor", cik: 1039399, why: "ATS: semi cap", segment: { code: "ATS", label: "ATS: Semiconductor Capital Equipment" } },
  { ticker: "RMD", name: "ResMed", shortName: "ResMed", cik: 943819, why: "ATS: HealthTech", segment: { code: "ATS", label: "ATS: HealthTech" } },
  { ticker: "ENPH", name: "Enphase Energy", shortName: "Enphase", cik: 1463101, why: "ATS: energy", segment: { code: "ATS", label: "ATS: Industrial and Smart Energy" } },
];
