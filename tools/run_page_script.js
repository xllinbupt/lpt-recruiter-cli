const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

function wrapPageScript(source, args) {
  return `
    (async () => {
      const __args = ${JSON.stringify(args || {})};
      const module = { exports: undefined };
      const exports = {};
      ${source}
      const __runner = typeof run === "function"
        ? run
        : (module && typeof module.exports === "function" ? module.exports : null);
      if (!__runner) {
        return JSON.stringify({ error: "No run(args) function exported by page script." });
      }
      const __result = await __runner(__args);
      return JSON.stringify(__result);
    })()
  `;
}

function invokeBbBrowserEval(tab, expression) {
  const result = spawnSync(
    "bb-browser",
    ["eval", "--tab", String(tab), "--json", expression],
    {
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024
    }
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `bb-browser exited with code ${result.status}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(result.stdout || "{}");
  } catch (error) {
    throw new Error(`Failed to parse bb-browser JSON output: ${error}\n${result.stdout}`);
  }

  if (!parsed.success) {
    throw new Error(parsed.error || "bb-browser eval returned success=false");
  }

  const payload = parsed.data?.result;
  if (typeof payload === "string") {
    try {
      return JSON.parse(payload);
    } catch (error) {
      throw new Error(`Failed to parse page-script result payload: ${error}\n${payload}`);
    }
  }

  return payload;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runPageScript(options) {
  const {
    tab,
    scriptPath,
    args = {},
    maxAttempts = 3,
    pendingWaitMs = 2000
  } = options || {};

  if (tab == null) {
    throw new Error("Missing required option: tab");
  }
  if (!scriptPath) {
    throw new Error("Missing required option: scriptPath");
  }

  const resolvedPath = path.resolve(scriptPath);
  const source = fs.readFileSync(resolvedPath, "utf8");
  const expression = wrapPageScript(source, args);

  let attempt = 0;
  let lastResult = null;
  while (attempt < maxAttempts) {
    attempt += 1;
    lastResult = invokeBbBrowserEval(tab, expression);
    if (!lastResult || !lastResult.pending) {
      return lastResult;
    }
    await sleep(pendingWaitMs);
  }

  return lastResult;
}

module.exports = {
  runPageScript,
  invokeBbBrowserEval,
  wrapPageScript
};

if (require.main === module) {
  (async () => {
    const [, , tabArg, scriptArg, argsArg] = process.argv;
    if (!tabArg || !scriptArg) {
      console.error("Usage: node run_page_script.js <tab> <scriptPath> [argsJson]");
      process.exit(1);
    }

    const args = argsArg ? JSON.parse(argsArg) : {};
    const result = await runPageScript({
      tab: Number(tabArg),
      scriptPath: scriptArg,
      args
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  })().catch((error) => {
    console.error(error.stack || String(error));
    process.exit(1);
  });
}
