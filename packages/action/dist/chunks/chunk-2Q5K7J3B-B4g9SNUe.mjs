import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
import { _ as __name } from './mermaid.core-CRDRLyWE.mjs';

// src/utils/imperativeState.ts
var ImperativeState = class {
  /**
   * @param init - Function that creates the default state.
   */
  constructor(init) {
    this.init = init;
    this.records = this.init();
  }
  static {
    __name(this, "ImperativeState");
  }
  reset() {
    this.records = this.init();
  }
};

export { ImperativeState as I };
