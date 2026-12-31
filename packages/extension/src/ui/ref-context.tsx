import { createContext } from "react";
import type { RefIndex } from "../shared/ref-tokens.ts";

export const RefIndexContext = createContext<RefIndex | null>(null);
