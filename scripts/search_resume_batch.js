/* @meta
{
  "name": "lpt/search_resume_batch",
  "description": "Search resumes on Liepin recruiter site across multiple structured queries and paginate results.",
  "domain": "lpt.liepin.com",
  "args": {
    "searches": { "required": true, "description": "Array of search specs." },
    "city_code": { "required": false, "description": "Optional city code, e.g. 010 for Beijing." },
    "page_size": { "required": false, "description": "Page size for refined search, defaults to 40." },
    "max_pages": { "required": false, "description": "Maximum pages to fetch per search, defaults to 4." },
    "per_query_limit": { "required": false, "description": "Maximum candidates to keep per query, defaults to 80." },
    "preferred_terms": { "required": false, "description": "Comma-separated preferred terms for reranking." },
    "timeout_ms": { "required": false, "description": "Wait timeout for page-native search XHR." },
    "limit": { "required": false, "description": "Optional final candidate cap." }
  },
  "readOnly": true
}
*/

async function run(args) {
  if (args?.mode === "get") {
    const store = window.__lptBatchSearchStore || { candidates: [], searches: [] };
    const offset = Math.max(0, parseInt(args.offset || "0", 10));
    const limit = Math.max(1, parseInt(args.limit || "10", 10));
    return {
      source: "page_store",
      count: store.candidates.length,
      searches: store.searches || [],
      candidates: store.candidates.slice(offset, offset + limit)
    };
  }

  const searchSpecs = normalizeSearchSpecs(args);
  if (!searchSpecs.length) {
    return { error: "Missing argument: searches" };
  }

  const searchUrl = args.search_url || "https://lpt.liepin.com/search";
  const timeoutMs = Math.max(3000, parseInt(args.timeout_ms || "12000", 10));
  const pageSize = Math.max(20, parseInt(args.page_size || "40", 10));
  const maxPages = Math.max(1, parseInt(args.max_pages || "4", 10));
  const perQueryLimit = Math.max(20, parseInt(args.per_query_limit || "80", 10));
  const finalLimit = args.limit ? Math.max(1, parseInt(args.limit, 10)) : null;

  if (!location.href.startsWith(searchUrl)) {
    location.href = searchUrl;
    return {
      pending: true,
      message: "Navigating to LPT search page, run again after the page finishes loading."
    };
  }

  installNetworkProbe();

  const queryInput = findQueryInput();
  if (!queryInput) {
    return {
      error: "Could not find the resume search input on the page.",
      currentUrl: location.href
    };
  }

  const mergedCandidates = new Map();
  const searchSummaries = [];

  for (const spec of searchSpecs) {
    const searchQuery = buildStructuredQuery(spec);
    if (!searchQuery) continue;

    const baseline = window.__lptSearchProbe.logs.length;
    setNativeValue(queryInput, searchQuery);
    fireInputEvents(queryInput);

    const searchTriggered = clickSearchButton() || pressEnter(queryInput);
    if (!searchTriggered) {
      searchSummaries.push({
        label: spec.label || searchQuery,
        query: searchQuery,
        error: "Could not trigger the resume search action."
      });
      continue;
    }

    const logEntry = await waitForSearchResponse(baseline, timeoutMs);
    if (!logEntry) {
      searchSummaries.push({
        label: spec.label || searchQuery,
        query: searchQuery,
        error: "Timed out waiting for com.liepin.searchfront4r.b.search response."
      });
      continue;
    }

    const initialParsed = parseSearchResponse(logEntry.responseText || "");
    if (!initialParsed.ok) {
      searchSummaries.push({
        label: spec.label || searchQuery,
        query: searchQuery,
        error: initialParsed.error
      });
      continue;
    }

    const firstForm = initialParsed.parsed.data?.cvSearchResultForm || {};
    const totalCount = firstForm.totalCount || 0;
    const derivedPageSize = (firstForm.cvSearchListFormList || []).length || pageSize;
    const totalPages = Math.min(maxPages, Math.max(1, Math.ceil(totalCount / Math.max(1, derivedPageSize))));

    let collected = normalizeSearchForm(firstForm, spec.label || searchQuery);
    for (let pageNumber = 2; pageNumber <= totalPages; pageNumber += 1) {
      const clickBaseline = window.__lptSearchProbe.logs.length;
      const clicked = clickPaginationTarget(pageNumber);
      if (!clicked) {
        break;
      }

      const nextLogEntry = await waitForSearchResponse(clickBaseline, timeoutMs);
      if (!nextLogEntry) {
        break;
      }

      const nextParsed = parseSearchResponse(nextLogEntry.responseText || "");
      if (!nextParsed.ok) {
        break;
      }

      const form = nextParsed.parsed.data?.cvSearchResultForm || {};
      const pageCandidates = normalizeSearchForm(form, spec.label || searchQuery);
      collected = collected.concat(pageCandidates);

      if (pageCandidates.length < derivedPageSize || collected.length >= perQueryLimit) {
        break;
      }
    }

    collected = applyLocalFilters(collected, {
      ...args,
      ...spec
    });
    collected = rerankCandidates(collected, {
      ...args,
      ...spec
    });
    collected = collected.slice(0, perQueryLimit);

    for (const candidate of collected) {
      mergeCandidate(mergedCandidates, candidate, spec.label || searchQuery);
    }

    searchSummaries.push({
      label: spec.label || searchQuery,
      query: searchQuery,
      totalCount,
      keptCount: collected.length
    });
  }

  let candidates = Array.from(mergedCandidates.values())
    .sort(compareMergedCandidates)
    .map(stripCandidateForOutput);

  if (finalLimit != null) {
    candidates = candidates.slice(0, finalLimit);
  }

  window.__lptBatchSearchStore = {
    storedAt: Date.now(),
    searches: searchSummaries,
    candidates
  };

  return {
    source: "page_xhr_batch",
    currentUrl: location.href,
    count: candidates.length,
    searches: searchSummaries,
    stored: true,
    candidates: args?.include_candidates ? candidates : []
  };
}

function normalizeSearchSpecs(args) {
  if (Array.isArray(args?.searches)) {
    return args.searches.filter(Boolean);
  }
  return [];
}

function installNetworkProbe() {
  if (window.__lptSearchProbe?.installed) {
    return;
  }

  const logs = [];
  const push = (entry) => {
    logs.push(entry);
    if (logs.length > 80) logs.shift();
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__lptMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptMeta || {};
    this.addEventListener("loadend", () => {
      const url = meta.url || "";
      if (!url.includes("com.liepin.searchfront4r.b.search")) return;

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

  window.__lptSearchProbe = {
    installed: true,
    logs
  };
}

function findQueryInput() {
  const selectors = [
    'input[placeholder*="搜职位"]',
    'input[placeholder*="公司"]',
    'input[placeholder*="行业"]',
    'input[type="text"]'
  ];

  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (el) return el;
  }
  return null;
}

function clickSearchButton() {
  const candidates = Array.from(document.querySelectorAll("button"));
  const button = candidates.find((el) => {
    const text = (el.innerText || el.textContent || "").trim();
    return text === "搜索";
  });
  if (!button) return false;
  button.click();
  return true;
}

function pressEnter(input) {
  if (!input) return false;
  input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", code: "Enter" }));
  input.dispatchEvent(new KeyboardEvent("keypress", { bubbles: true, key: "Enter", code: "Enter" }));
  input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Enter", code: "Enter" }));
  return true;
}

function setNativeValue(element, value) {
  const descriptor = Object.getOwnPropertyDescriptor(element.__proto__, "value")
    || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  if (descriptor?.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }
}

function fireInputEvents(element) {
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function compactText(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function isVisible(element) {
  if (!element) return false;
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== "none"
    && style.visibility !== "hidden"
    && rect.width > 0
    && rect.height > 0;
}

async function waitForSearchResponse(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptSearchProbe?.logs || [];
    const entry = logs.slice(startIndex).reverse().find((item) => item.status === 200);
    if (entry) return entry;
    await sleep(250);
  }
  return null;
}

function parseSearchResponse(responseText) {
  try {
    const parsed = JSON.parse(responseText || "{}");
    if (parsed.flag !== 1) {
      return {
        ok: false,
        error: parsed.msg || parsed.code || "Search API returned failure."
      };
    }
    return {
      ok: true,
      parsed
    };
  } catch (error) {
    return {
      ok: false,
      error: `Failed to parse search response JSON: ${error}`
    };
  }
}

function normalizeSearchForm(form, queryLabel) {
  return (form.cvSearchListFormList || []).map((item) => normalizeCandidate(item, queryLabel));
}

function clickPaginationTarget(pageNumber) {
  const targetText = String(pageNumber);
  const pageLink = Array.from(document.querySelectorAll("a, button"))
    .find((el) => isVisible(el) && compactText(el.innerText || el.textContent || "") === targetText);
  if (pageLink) {
    pageLink.click();
    return true;
  }

  const nextButton = Array.from(document.querySelectorAll("button, a, li, span"))
    .find((el) => isVisible(el) && compactText(el.innerText || el.textContent || "") === "下一页");
  if (nextButton && typeof nextButton.click === "function") {
    nextButton.click();
    return true;
  }
  return false;
}

function normalizeCandidate(item, queryLabel) {
  const candidate = {
    resIdEncode: item.resIdEncode || null,
    usercId: item.usercId || null,
    imId: item.imId || null,
    name: item.resName || null,
    gender: item.resSex || null,
    age: item.ageShow || null,
    city: item.resDqName || null,
    activeStatus: item.activeStatus?.name || null,
    expectCity: item.wantDq || null,
    expectTitle: item.wantJobTitle || null,
    expectSalary: item.wantSalary || null,
    degree: item.resEdulevelName || null,
    workYears: item.workYearsShow || null,
    resumeUrl: normalizeDetailUrl(item.resumeUrl || null),
    workExperiences: item.workExpList || [],
    eduExperiences: item.eduExpList || [],
    tags: item.tags || [],
    rankingScore: 0,
    queryLabels: queryLabel ? [queryLabel] : []
  };
  candidate._searchText = buildCandidateSearchText(candidate);
  return candidate;
}

function normalizeDetailUrl(url) {
  if (!url) return null;
  return String(url).replace("/cvview/showresumedetail", "/resume/detail");
}

function applyLocalFilters(candidates, args) {
  const cityCode = args.city_code || "";
  const gender = (args.gender || "").trim();
  const activeStatus = (args.active_status || "").trim().toLowerCase();
  const companyName = (args.company_name || "").trim().toLowerCase();
  const eduLevels = normalizeCommaInput(args.edu_levels).map(normalizeEducationLabel);
  const ageLow = normalizeNumber(args.age_low);
  const ageHigh = normalizeNumber(args.age_high);
  const salaryLow = normalizeNumber(args.salary_low_k);
  const salaryHigh = normalizeNumber(args.salary_high_k);

  return candidates.filter((candidate) => {
    if (cityCode === "010" && !isBeijingCandidate(candidate)) {
      return false;
    }

    if (gender && candidate.gender && candidate.gender !== gender) {
      return false;
    }

    if (activeStatus && candidate.activeStatus && !String(candidate.activeStatus).toLowerCase().includes(activeStatus)) {
      return false;
    }

    if (companyName) {
      const companyText = (candidate.workExperiences || [])
        .map((item) => item.compName || "")
        .join(" ")
        .toLowerCase();
      if (!companyText.includes(companyName)) {
        return false;
      }
    }

    if (eduLevels.length) {
      const degree = normalizeEducationLabel(candidate.degree);
      if (!eduLevels.includes(degree)) {
        return false;
      }
    }

    const age = parseAge(candidate.age);
    if (ageLow != null && age != null && age < ageLow) return false;
    if (ageHigh != null && age != null && age > ageHigh) return false;

    if (salaryLow != null || salaryHigh != null) {
      const parsedSalary = parseSalaryRange(candidate.expectSalary);
      if (parsedSalary) {
        if (salaryLow != null && parsedSalary.high != null && parsedSalary.high < salaryLow) return false;
        if (salaryHigh != null && parsedSalary.low != null && parsedSalary.low > salaryHigh) return false;
      }
    }

    return true;
  });
}

function rerankCandidates(candidates, args) {
  const preferredTerms = splitPreferredTerms(args.preferred_terms);
  return candidates
    .map((candidate) => {
      const score = preferredTerms.reduce((acc, term) => {
        return candidate._searchText.includes(term.toLowerCase()) ? acc + 1 : acc;
      }, 0);
      return {
        ...candidate,
        rankingScore: score
      };
    })
    .sort((a, b) => {
      if ((b.rankingScore || 0) !== (a.rankingScore || 0)) {
        return (b.rankingScore || 0) - (a.rankingScore || 0);
      }
      return 0;
    });
}

function splitPreferredTerms(input) {
  if (!input) return [];
  return String(input)
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function mergeCandidate(map, candidate, queryLabel) {
  const key = candidate.resIdEncode || `${candidate.name || ""}-${candidate.resumeUrl || ""}`;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, {
      ...candidate,
      queryLabels: Array.from(new Set([...(candidate.queryLabels || []), queryLabel].filter(Boolean))),
      matchedQueries: 1,
      aggregateScore: candidate.rankingScore || 0
    });
    return;
  }

  const mergedQueryLabels = Array.from(new Set([...(existing.queryLabels || []), ...(candidate.queryLabels || []), queryLabel].filter(Boolean)));
  map.set(key, {
    ...existing,
    ...candidate,
    workExperiences: existing.workExperiences?.length ? existing.workExperiences : candidate.workExperiences,
    eduExperiences: existing.eduExperiences?.length ? existing.eduExperiences : candidate.eduExperiences,
    tags: existing.tags?.length ? existing.tags : candidate.tags,
    queryLabels: mergedQueryLabels,
    matchedQueries: mergedQueryLabels.length,
    rankingScore: Math.max(existing.rankingScore || 0, candidate.rankingScore || 0),
    aggregateScore: (existing.aggregateScore || 0) + (candidate.rankingScore || 0) + 1
  });
}

function compareMergedCandidates(a, b) {
  if ((b.aggregateScore || 0) !== (a.aggregateScore || 0)) {
    return (b.aggregateScore || 0) - (a.aggregateScore || 0);
  }
  if ((b.matchedQueries || 0) !== (a.matchedQueries || 0)) {
    return (b.matchedQueries || 0) - (a.matchedQueries || 0);
  }
  return (b.rankingScore || 0) - (a.rankingScore || 0);
}

function stripCandidateForOutput(candidate) {
  return {
    resIdEncode: candidate.resIdEncode || null,
    usercId: candidate.usercId || null,
    imId: candidate.imId || null,
    name: candidate.name || null,
    gender: candidate.gender || null,
    age: candidate.age || null,
    city: candidate.city || null,
    activeStatus: candidate.activeStatus || null,
    expectCity: candidate.expectCity || null,
    expectTitle: candidate.expectTitle || null,
    expectSalary: candidate.expectSalary || null,
    degree: candidate.degree || null,
    workYears: candidate.workYears || null,
    resumeUrl: candidate.resumeUrl || null,
    workExperiences: (candidate.workExperiences || []).slice(0, 3),
    eduExperiences: (candidate.eduExperiences || []).slice(0, 2),
    tags: candidate.tags || [],
    rankingScore: candidate.rankingScore || 0,
    queryLabels: candidate.queryLabels || [],
    matchedQueries: candidate.matchedQueries || 0,
    aggregateScore: candidate.aggregateScore || 0
  };
}

function buildStructuredQuery(args) {
  if (args.query) return String(args.query).trim();

  const parts = [
    ...normalizeKeywordInput(args.core_terms),
    ...normalizeKeywordInput(args.background_terms),
    ...normalizeKeywordInput(args.keywords)
  ];

  const unique = [];
  const seen = new Set();
  for (const part of parts) {
    const cleaned = String(part || "").trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cleaned);
  }

  const englishTerms = [];
  const nonEnglishTerms = [];
  for (const term of unique) {
    if (/^[a-z0-9+_.#-]+$/i.test(term)) {
      englishTerms.push(term);
    } else {
      nonEnglishTerms.push(term);
    }
  }

  const segments = [];
  if (nonEnglishTerms.length) segments.push(nonEnglishTerms.join(" "));
  if (englishTerms.length) segments.push(englishTerms.join(","));
  return segments.join(" ").trim();
}

function normalizeKeywordInput(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  return String(input)
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeCommaInput(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input.map((item) => String(item).trim()).filter(Boolean);
  return String(input)
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeNumber(value) {
  if (value == null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function isBeijingCandidate(candidate) {
  const text = `${candidate.city || ""} ${candidate.expectCity || ""}`.toLowerCase();
  return text.includes("北京");
}

function parseSalaryRange(raw) {
  if (!raw) return null;
  const text = String(raw).toLowerCase();
  const match = text.match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*k/);
  if (match) {
    return { low: Number(match[1]), high: Number(match[2]) };
  }
  const single = text.match(/(\d+(?:\.\d+)?)\s*k/);
  if (single) {
    const value = Number(single[1]);
    return { low: value, high: value };
  }
  return null;
}

function parseAge(raw) {
  if (!raw) return null;
  const match = String(raw).match(/(\d{2})/);
  return match ? Number(match[1]) : null;
}

function normalizeEducationLabel(raw) {
  const text = String(raw || "").trim().toLowerCase();
  if (!text) return "";
  if (text.includes("博士")) return "博士/博士后";
  if (text.includes("硕士")) return "硕士";
  if (text.includes("本科")) return "本科";
  if (text.includes("大专")) return "大专";
  if (text.includes("中专") || text.includes("中技")) return "中专/中技";
  if (text.includes("高中")) return "高中及以下";
  return String(raw || "").trim();
}

function buildCandidateSearchText(candidate) {
  const parts = [
    candidate.name,
    candidate.city,
    candidate.expectCity,
    candidate.expectTitle,
    candidate.expectSalary,
    candidate.degree,
    candidate.workYears,
    ...(candidate.tags || []),
    ...(candidate.workExperiences || []).flatMap((item) => [item.title, item.compName]),
    ...(candidate.eduExperiences || []).flatMap((item) => [item.schoolName, item.major])
  ];
  return parts.filter(Boolean).join(" ").toLowerCase();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}
