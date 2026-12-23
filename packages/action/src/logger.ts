import * as core from "@actions/core";
import type { Logger } from "@open-changestack/schema";

export function createActionLogger(): Logger {
  return {
    info(m: string): void {
      core.info(m);
    },
    warn(m: string): void {
      core.warning(m);
    },
    debug(m: string): void {
      core.debug(m);
    },
  };
}
