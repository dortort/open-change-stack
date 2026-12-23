import pkg from "../package.json" with { type: "json" };

export const GENERATOR_VERSION: string = pkg.version;
