/* @meta
{
  "name": "lpt/change_inbound_status",
  "description": "Preview or apply an inbound resume status change on the recruiter inbound page.",
  "domain": "lpt.liepin.com",
  "args": {
    "to_status": { "required": true, "description": "Target status: unprocessed, passed, rejected, filtered" },
    "apply_id": { "required": false, "description": "Single applyId to update" },
    "apply_ids": { "required": false, "description": "Comma-separated applyIds to update" },
    "source_status": { "required": false, "description": "Status bucket used when deriving applyIds from page cards. Defaults to unprocessed." },
    "card_index": { "required": false, "description": "0-based inbound card index, defaults to 0 when deriving from page" },
    "candidate_keyword": { "required": false, "description": "Optional keyword to choose the candidate by visible text" },
    "substate": { "required": false, "description": "Optional interviewStatus / substate value" },
    "page_url": { "required": false, "description": "Custom inbound page URL, defaults to https://lpt.liepin.com/resume/apply" },
    "timeout_ms": { "required": false, "description": "How long to wait for the inbound list XHR, defaults to 12000" },
    "confirm_apply": { "required": false, "description": "Set to true to actually submit the status change. Default is preview-only." }
  },
  "readOnly": false
}
*/

async function run(args) {
  if (!args || !args.to_status) {
    return { error: "Missing argument: to_status" };
  }

  const toStatus = normalizeStatus(args.to_status);
  const confirmApply = normalizeBoolean(args.confirm_apply);
  const timeoutMs = Math.max(3000, parseInt(args.timeout_ms || "12000", 10));

  let resolvedApplyIds = normalizeApplyIds(args.apply_ids, args.apply_id);
  let candidatePreview = null;
  let deriveContext = null;

  if (!resolvedApplyIds.length) {
    const pageUrl = args.page_url || "https://lpt.liepin.com/resume/apply";
    const sourceStatus = normalizeStatus(args.source_status || "unprocessed");

    if (!location.href.startsWith(pageUrl)) {
      location.href = pageUrl;
      return {
        pending: true,
        message: "Navigating to the inbound resume page to derive applyId, run again after the page finishes loading."
      };
    }

    installInboundProbe();
    const baseline = window.__lptInboundStatusProbe.logs.length;
    await triggerInboundRefresh(sourceStatus);

    const entry = await waitForInboundResponse(baseline, timeoutMs);
    if (!entry) {
      return {
        error: "Timed out waiting for inbound list XHR while deriving applyId.",
        currentUrl: location.href
      };
    }

    const parsed = safeParseJson(entry.responseText);
    if (!parsed || parsed.flag !== 1) {
      return {
        error: parsed?.msg || "Inbound list API returned failure while deriving applyId.",
        code: parsed?.code,
        currentUrl: location.href
      };
    }

    const candidates = findCandidateArray(parsed) || [];
    const picked = pickCandidate(candidates, {
      cardIndex: parseInt(args.card_index || "0", 10),
      candidateKeyword: args.candidate_keyword || ""
    });

    if (!picked) {
      return {
        error: "Could not match a candidate from inbound list and no applyId was provided.",
        currentUrl: location.href
      };
    }

    const applyId = pickFirst(picked, ["applyId", "apply_id"]);
    if (!applyId) {
      return {
        error: "Matched candidate did not contain applyId.",
        matchedCandidate: picked
      };
    }

    resolvedApplyIds = [String(applyId)];
    candidatePreview = normalizeInboundCandidate(picked);
    deriveContext = {
      sourceStatus,
      requestContext: {
        url: entry.url,
        method: entry.method,
        applyCondition: decodeFormBody(entry.requestBody || "").applyCondition || null
      }
    };
  }

  const form = {
    applyIds: resolvedApplyIds.join(","),
    applyStatus: statusCodeOf(toStatus),
    interviewStatus: args.substate == null ? "" : String(args.substate)
  };

  if (!confirmApply) {
    return {
      source: "preview_only",
      note: "Set confirm_apply=true to actually submit the status change.",
      candidatePreview,
      deriveContext,
      request: {
        url: "https://api-lpt.liepin.com/api/com.liepin.rapply.platform.e.batch-modify-applyStatus",
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded; charset=UTF-8"
        },
        form,
        body: new URLSearchParams(form).toString()
      }
    };
  }

  const response = await fetch(
    "https://api-lpt.liepin.com/api/com.liepin.rapply.platform.e.batch-modify-applyStatus",
    {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8"
      },
      credentials: "include",
      body: new URLSearchParams(form).toString()
    }
  );

  const text = await response.text();
  const json = safeParseJson(text);

  return {
    source: "applied",
    candidatePreview,
    deriveContext,
    request: {
      url: "https://api-lpt.liepin.com/api/com.liepin.rapply.platform.e.batch-modify-applyStatus",
      method: "POST",
      form
    },
    response: {
      status: response.status,
      ok: response.ok,
      json,
      textPreview: text.slice(0, 500)
    }
  };
}

function installInboundProbe() {
  if (window.__lptInboundStatusProbe?.installed) {
    return;
  }

  const logs = [];
  const push = (entry) => {
    logs.push(entry);
    if (logs.length > 50) logs.shift();
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__lptInboundStatusMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptInboundStatusMeta || {};
    this.addEventListener("loadend", () => {
      const url = meta.url || "";
      if (!url.includes("com.liepin.rapply.platform.e.serch-by-usere.v2")) return;

      push({
        url,
        method: meta.method || "POST",
        requestBody: typeof body === "string" ? body : "",
        status: this.status,
        responseText: typeof this.responseText === "string" ? this.responseText : ""
      });
    });
    return originalSend.call(this, body);
  };

  window.__lptInboundStatusProbe = {
    installed: true,
    logs
  };
}

async function triggerInboundRefresh(targetStatus) {
  const current = getSelectedStatus();
  if (current !== targetStatus) {
    clickStatus(targetStatus);
    return;
  }

  const alternate = targetStatus === "unprocessed" ? "passed" : "unprocessed";
  clickStatus(alternate);
  await sleep(400);
  clickStatus(targetStatus);
}

function getSelectedStatus() {
  const map = {
    未处理: "unprocessed",
    通过筛选: "passed",
    不合适: "rejected",
    被过滤的简历: "filtered"
  };

  const elements = Array.from(document.querySelectorAll("[role='radio'], label, button, div, span"));
  for (const element of elements) {
    const text = (element.innerText || element.textContent || "").trim();
    if (!map[text]) continue;

    const checked = element.getAttribute("aria-checked") === "true"
      || element.getAttribute("checked") != null
      || /checked|selected|active/i.test(element.className || "");
    if (checked) return map[text];
  }

  return null;
}

function clickStatus(status) {
  const label = {
    unprocessed: "未处理",
    passed: "通过筛选",
    rejected: "不合适",
    filtered: "被过滤的简历"
  }[status];

  const element = findClickableByExactText(label);
  if (!element) {
    throw new Error("Could not find status control: " + label);
  }
  element.click();
}

function findClickableByExactText(text) {
  const candidates = Array.from(document.querySelectorAll("*"));
  return candidates.find((element) => {
    const content = (element.innerText || element.textContent || "").trim();
    if (content !== text) return false;
    return typeof element.click === "function";
  }) || null;
}

async function waitForInboundResponse(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptInboundStatusProbe?.logs || [];
    const entry = logs.slice(startIndex).reverse().find((item) => item.status === 200);
    if (entry) return entry;
    await sleep(250);
  }
  return null;
}

function pickCandidate(candidates, options) {
  const candidateKeyword = String(options.candidateKeyword || "").trim();
  const cardIndex = Number.isFinite(options.cardIndex) ? options.cardIndex : 0;

  if (candidateKeyword) {
    return candidates.find((item) => stringifyCandidate(item).includes(candidateKeyword)) || null;
  }

  return candidates[cardIndex] || null;
}

function stringifyCandidate(item) {
  return [
    item?.resName,
    item?.cname,
    item?.wantJobTitle,
    item?.jobtitle,
    item?.company,
    item?.resDq,
    item?.resumeUrl
  ].filter(Boolean).join(" ");
}

function findCandidateArray(root) {
  const seen = new Set();
  const queue = [root];

  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);

    if (Array.isArray(node)) {
      if (node.length && node.every((item) => isCandidateLike(item))) {
        return node;
      }
      for (const item of node) queue.push(item);
      continue;
    }

    for (const value of Object.values(node)) {
      queue.push(value);
    }
  }

  return null;
}

function isCandidateLike(item) {
  if (!item || typeof item !== "object") return false;
  const keys = Object.keys(item);
  const hitCount = [
    "resIdEncode",
    "resumeUrl",
    "usercId",
    "usercIdEncode",
    "resName",
    "cname",
    "applyId"
  ].filter((key) => keys.includes(key)).length;
  return hitCount >= 2;
}

function decodeFormBody(body) {
  const params = new URLSearchParams(body);
  const decoded = {};
  for (const [key, value] of params.entries()) {
    if (key === "applyCondition") {
      try {
        decoded[key] = JSON.parse(value);
      } catch {
        decoded[key] = value;
      }
    } else {
      decoded[key] = value;
    }
  }
  return decoded;
}

function normalizeInboundCandidate(item) {
  return {
    applyId: pickFirst(item, ["applyId", "apply_id"]),
    resIdEncode: pickFirst(item, ["resIdEncode", "encodeResId", "resumeIdEncode"]),
    usercId: pickFirst(item, ["usercId", "usercIdEncode", "userId"]),
    name: pickFirst(item, ["resName", "cname", "name"]),
    gender: pickFirst(item, ["resSex", "genderCode", "sex"]),
    age: pickFirst(item, ["ageShow", "age"]),
    city: pickFirst(item, ["resDq", "resDqName", "dq"]),
    degree: pickFirst(item, ["resEdulevelName", "eduLevelName", "edu"]),
    workYears: pickFirst(item, ["workYearsShow", "resWorkYear", "workYear"]),
    activeStatus: pickFirst(item, ["activeStatusName", "activeStatus"]),
    expectTitle: pickFirst(item, ["wantJobTitle", "jobTitle", "title"]),
    expectSalary: pickFirst(item, ["wantSalary", "salary"]),
    currentCompany: pickFirst(item, ["company", "compName"]),
    currentTitle: pickFirst(item, ["jobtitle", "currentJobTitle"]),
    ejobId: pickFirst(item, ["ejobId", "jobId"]),
    ejobTitle: pickFirst(item, ["ejobTitle", "jobName"]),
    resumeUrl: pickFirst(item, ["resumeUrl"]),
    applyStatus: pickFirst(item, ["applyStatus", "catetory", "category"]),
    raw: item
  };
}

function pickFirst(object, keys) {
  for (const key of keys) {
    if (object[key] != null && object[key] !== "") return object[key];
  }
  return null;
}

function normalizeApplyIds(applyIds, applyId) {
  if (Array.isArray(applyIds)) {
    return applyIds.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof applyIds === "string" && applyIds.trim()) {
    return applyIds.split(",").map((item) => item.trim()).filter(Boolean);
  }
  if (applyId != null && String(applyId).trim()) {
    return [String(applyId).trim()];
  }
  return [];
}

function normalizeStatus(input) {
  const value = String(input || "unprocessed").trim().toLowerCase();
  const aliases = {
    "0": "unprocessed",
    "1": "passed",
    "2": "rejected",
    "4": "filtered",
    unprocessed: "unprocessed",
    passed: "passed",
    rejected: "rejected",
    filtered: "filtered",
    pending: "unprocessed",
    pass: "passed",
    reject: "rejected"
  };
  return aliases[value] || "unprocessed";
}

function statusCodeOf(status) {
  return {
    unprocessed: "0",
    passed: "1",
    rejected: "2",
    filtered: "4"
  }[status] || "0";
}

function normalizeBoolean(value) {
  return value === true || value === "true" || value === "1" || value === 1;
}

function safeParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}
