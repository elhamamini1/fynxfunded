import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { paymentsPaused } from "../../functions/src/stripe/paymentAvailability";

// While the shared hold is on, no screen may tell a visitor to buy something the server refuses.
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return name === "test" ? [] : files(path);
  return path.endsWith(".tsx") && name !== "i18n.tsx" ? [path] : [];
});
it("shows no purchase prompt while purchases are paused", () => {
  if (!paymentsPaused()) return;
  const prompt = /(?:^|[>"`\s])(?:Start (?:a |your |the )?challenge\b(?! rules)|Purchase a challenge|Buy (?:a |now|challenge)|Pay \$)/i;
  const found = files("src").flatMap(path => readFileSync(path, "utf8").split("\n")
    .filter(line => !/^\s*(?:\/\/|\*|import)/.test(line) && prompt.test(line)).map(line => `${path}: ${line.trim().slice(0, 100)}`));
  expect(found).toEqual([]);
});
