import "server-only";

import { nasaAdapter } from "../adapters/nasa.server.ts";
import type { SourceAdapter } from "./contract.ts";

export const productionAdapters: readonly SourceAdapter[] = Object.freeze([nasaAdapter]);
