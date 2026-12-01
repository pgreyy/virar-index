// ERC-8021 Builder Code suffix appended to every write (the web app's dataSuffix, and every step /api/tx returns).
// Falls back to the suffix the deploy used.
import { Attribution } from "ox/erc8021";
import type { Hex } from "viem";
import deployment from "../../../deployments/base.json";

export const builderSuffix: Hex = process.env.NEXT_PUBLIC_BUILDER_CODE
  ? Attribution.toDataSuffix({ codes: [process.env.NEXT_PUBLIC_BUILDER_CODE] })
  : (deployment.builderCodeSuffix as Hex);
