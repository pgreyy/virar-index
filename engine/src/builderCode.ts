// ERC-8021 Builder Code suffix, appended to the calldata (or init code) of every transaction we send.
import { Attribution } from "ox/erc8021";
import { concatHex, type Hex } from "viem";
import "./env.js";

export function builderSuffix(code = process.env.BUILDER_CODE): Hex {
  if (!code) throw new Error("BUILDER_CODE missing");
  return Attribution.toDataSuffix({ codes: [code] });
}

export const withSuffix = (data: Hex, suffix: Hex = builderSuffix()): Hex => concatHex([data, suffix]);
