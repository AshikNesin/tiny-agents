import { isIP, type LookupFunction } from "node:net";

export function pinnedLookup(addresses: readonly string[]): LookupFunction {
  const entries = addresses.map((address) => ({ address, family: isIP(address) }));
  return (hostname, options, callback) => {
    const family = options.family;
    const wanted = entries.filter(
      (entry) => !family || family === entry.family || family === `IPv${entry.family}`,
    );
    if (wanted.length === 0) {
      const error = Object.assign(new Error(`No checked address for ${hostname}.`), {
        code: "ENOTFOUND",
      });
      callback(error, "", 0);
    } else if (options.all) {
      callback(null, wanted);
    } else {
      callback(null, wanted[0]!.address, wanted[0]!.family);
    }
  };
}
