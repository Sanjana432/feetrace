import { readFileSync, statSync } from "node:fs";
import { invoice, InputError } from "./invoice.mts";
import { scenario } from "./examples.mts";

try {
  const args = process.argv.slice(2);
  let report;
  if (args[0] === "--input" && args.length === 2) {
    const file = args[1];
    if (statSync(file).size > 150_000) throw new InputError("Use an input file no larger than 150 KB.");
    const { period, events } = JSON.parse(readFileSync(file, "utf8"));
    report = invoice(period, events);
  } else if (args.length <= 1) {
    report = scenario(args[0]);
  } else {
    throw new InputError("Use node cli.mts [closed|grace|conflict] or node cli.mts --input data.json.");
  }
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
