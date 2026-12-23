import { buildIfStale } from "../scripts/dist-freshness.ts";

export default function globalSetup(): void {
  buildIfStale();
}
