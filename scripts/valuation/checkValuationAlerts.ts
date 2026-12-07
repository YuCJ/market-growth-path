import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildAlertMessages,
  nextAlertState,
  type AlertState,
} from "../../src/dashboards/valuation/analysis/alerts.ts";
import { evaluateValuation } from "../../src/dashboards/valuation/analysis/valuation.ts";
import {
  parseBondCsv,
  parseCapeCsv,
  parsePeCsv,
} from "../../src/dashboards/valuation/data/canonical.ts";
import { sendTextMessage } from "../../src/shared/telegram.ts";
import { getRequiredEnv, loadDotEnv } from "../shared/env.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dataDir = resolve(repoRoot, "data", "valuation");
const statePath = resolve(dataDir, "alert-state.json");

async function main(): Promise<void> {
  await loadDotEnv(repoRoot);
  const dryRun = process.env.VALUATION_ALERT_DRY_RUN === "1";

  const canonical = (name: string) => readFile(resolve(dataDir, "canonical", name), "utf8");
  const evaluation = evaluateValuation(
    {
      pe: parsePeCsv(await canonical("market-pe.v1.csv")),
      bonds: parseBondCsv(await canonical("bond-yield-10y-monthly.v1.csv")),
      cape: parseCapeCsv(await canonical("us-cape-monthly.v1.csv")),
    },
    new Date(),
  );

  const previous = await readState();
  const next = nextAlertState(previous, evaluation);
  const messages = buildAlertMessages(
    previous,
    next,
    evaluation,
    process.env.VALUATION_DASHBOARD_URL?.trim() || undefined,
  );

  if (dryRun) {
    console.log(messages.length ? messages.join("\n\n----\n\n") : "No valuation alerts.");
    return;
  }

  if (messages.length > 0) {
    const token = getRequiredEnv("TELEGRAM_BOT_TOKEN");
    const chatId = getRequiredEnv("TELEGRAM_CHAT_ID");
    for (const message of messages) {
      await sendTextMessage(token, chatId, message);
    }
    console.log(`Sent ${messages.length} valuation alert(s).`);
  } else {
    console.log("No valuation alerts.");
  }

  // Saved only after every message went out, so a failed send is retried next run.
  await writeFile(statePath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
}

async function readState(): Promise<AlertState | null> {
  try {
    return JSON.parse(await readFile(statePath, "utf8")) as AlertState;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
