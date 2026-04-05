const fs = require("fs");
const path = require("path");
const { runPageScript } = require("./run_page_script");

const SEARCH_TAB = Number(process.env.SEARCH_TAB || "2");
const DETAIL_TAB = Number(process.env.DETAIL_TAB || "6");
const ROOT = path.resolve(__dirname, "..");
const SEARCH_SCRIPT = path.join(ROOT, "scripts", "search_resume_batch.js");
const SEND_SCRIPT = path.join(ROOT, "scripts", "detail_contact_and_message.js");

const OUTPUT_DIR = "/tmp";
const STAMP = new Date().toISOString().replace(/[:.]/g, "-");
const JSON_PATH = path.join(OUTPUT_DIR, `lpt_outreach_results_${STAMP}.json`);
const CSV_PATH = path.join(OUTPUT_DIR, `lpt_outreach_results_${STAMP}.csv`);
const PROGRESS_JSON_PATH = path.join(OUTPUT_DIR, `lpt_outreach_progress_${STAMP}.json`);
const PROGRESS_CSV_PATH = path.join(OUTPUT_DIR, `lpt_outreach_progress_${STAMP}.csv`);
const DRY_RUN = process.env.DRY_RUN === "1";

const TARGET_COUNT = 100;
const MAX_PROCESS = 140;

const SEARCH_ARGS = {
  searches: [
    {
      label: "招聘AI产品经理",
      core_terms: "AI产品经理,产品经理",
      background_terms: "招聘,招聘系统,AI招聘,HR产品,招聘平台",
      preferred_terms: "招聘,AI招聘,招聘系统,HR产品,招聘平台,Agent"
    },
    {
      label: "招聘Agent产品",
      core_terms: "AI产品经理,产品经理",
      background_terms: "招聘,Agent,智能体,AI面试",
      preferred_terms: "招聘,Agent,智能体,AI面试,大模型"
    },
    {
      label: "HR SaaS与招聘系统",
      core_terms: "产品经理",
      background_terms: "HRIS,ATS,招聘系统,北森,Moka,飞书人事",
      preferred_terms: "HRIS,ATS,招聘系统,北森,Moka,飞书人事"
    },
    {
      label: "招聘平台AI化",
      core_terms: "产品经理,AI产品经理",
      background_terms: "智联招聘,科锐国际,招聘平台,AI招聘,AI面试",
      preferred_terms: "智联招聘,科锐国际,招聘平台,AI招聘,AI面试"
    },
    {
      label: "AI产品经理泛化",
      core_terms: "AI产品经理,产品经理",
      background_terms: "大模型,AIGC,AI应用,智能体,Agent",
      preferred_terms: "AI产品经理,大模型,AIGC,智能体,Agent"
    },
    {
      label: "B端AI产品",
      core_terms: "B端产品经理,平台产品经理,产品经理",
      background_terms: "企业服务,SaaS,AI,大模型,Agent",
      preferred_terms: "B端产品经理,平台产品经理,企业服务,SaaS,Agent"
    },
    {
      label: "人力数字化AI",
      core_terms: "产品经理",
      background_terms: "人力数字化,HR SaaS,员工服务台,人力信息系统,招聘",
      preferred_terms: "人力数字化,HR SaaS,员工服务台,人力信息系统,招聘"
    },
    {
      label: "Agent工具链",
      core_terms: "AI产品经理,产品经理",
      background_terms: "Agent,Dify,Coze,FastGPT,RAG,大模型",
      preferred_terms: "Agent,Dify,Coze,FastGPT,RAG,大模型"
    },
    {
      label: "企业服务AI",
      core_terms: "产品经理,平台产品经理",
      background_terms: "企业服务,SaaS,CRM,AI,智能体",
      preferred_terms: "企业服务,SaaS,CRM,AI,智能体"
    },
    {
      label: "AI面试测评",
      core_terms: "产品经理,AI产品经理",
      background_terms: "AI面试,面试官,测评,数字人,招聘",
      preferred_terms: "AI面试,面试官,测评,数字人,招聘"
    },
    {
      label: "HR厂商背景",
      core_terms: "产品经理",
      background_terms: "北森,Moka,用友,金蝶,飞书人事,智联招聘",
      preferred_terms: "北森,Moka,用友,金蝶,飞书人事,智联招聘"
    },
    {
      label: "AI产品经理大盘",
      query: "AI产品经理",
      preferred_terms: "AI产品经理,大模型,AIGC,Agent,智能体"
    },
    {
      label: "HR产品经理大盘",
      query: "HR产品经理",
      preferred_terms: "HR产品经理,招聘,HR SaaS,人力数字化,ATS,HRIS"
    },
    {
      label: "B端产品经理大盘",
      query: "B端产品经理",
      preferred_terms: "B端产品经理,企业服务,SaaS,AI,招聘"
    },
    {
      label: "平台产品经理大盘",
      query: "平台产品经理",
      preferred_terms: "平台产品经理,SaaS,AI,Agent,招聘"
    },
    {
      label: "产品经理大盘",
      query: "产品经理",
      preferred_terms: "AI,招聘,Agent,HR SaaS,人力数字化"
    },
    {
      label: "招聘自动化",
      core_terms: "产品经理,AI产品经理",
      background_terms: "招聘自动化,人才获取,AI面试,寻人,ATS",
      preferred_terms: "招聘自动化,人才获取,AI面试,寻人,ATS"
    },
    {
      label: "招聘域资深产品",
      core_terms: "产品总监,产品经理",
      background_terms: "招聘,招聘平台,HR SaaS,智联招聘,北森",
      preferred_terms: "招聘,招聘平台,HR SaaS,智联招聘,北森"
    }
  ],
  city_code: "010",
  workyears: "3,25",
  edu_levels: "本科,硕士,博士/博士后",
  page_size: 40,
  max_pages: 5,
  per_query_limit: 100,
  limit: 400
};

async function main() {
  const fetchedCandidates = [];
  const searchSummaries = [];
  const chunkSize = 3;
  console.log("Starting batch search...");

  for (const spec of SEARCH_ARGS.searches) {
    console.log(`Running search: ${spec.label}`);
    let searchResult;
    try {
      searchResult = await runPageScript({
        tab: SEARCH_TAB,
        scriptPath: SEARCH_SCRIPT,
        args: {
          ...SEARCH_ARGS,
          searches: [spec]
        },
        maxAttempts: 3,
        pendingWaitMs: 3000
      });
    } catch (error) {
      console.log(`  -> search failed: ${error}`);
      continue;
    }

    if (!searchResult || searchResult.error) {
      console.log(`  -> search returned error: ${JSON.stringify(searchResult)}`);
      continue;
    }

    searchSummaries.push(...(searchResult.searches || []));
    console.log(`  -> stored ${searchResult.count} candidates`);

    for (let offset = 0; offset < (searchResult.count || 0); offset += chunkSize) {
      const chunk = await runPageScript({
        tab: SEARCH_TAB,
        scriptPath: SEARCH_SCRIPT,
        args: {
          mode: "get",
          offset,
          limit: chunkSize
        },
        maxAttempts: 2,
        pendingWaitMs: 1000
      });
      fetchedCandidates.push(...(chunk?.candidates || []));
      console.log(`     fetched ${Math.min(offset + chunkSize, searchResult.count)}/${searchResult.count}`);
    }
  }

  const ranked = rankCandidates(fetchedCandidates);
  console.log(`Ranked candidates available: ${ranked.length}`);

  if (DRY_RUN) {
    const dryCandidates = ranked.slice(0, TARGET_COUNT).map((candidate, index) => ({
      rank: index + 1,
      name: candidate.name || "",
      city: candidate.city || "",
      expectCity: candidate.expectCity || "",
      expectTitle: candidate.expectTitle || "",
      expectSalary: candidate.expectSalary || "",
      workYears: candidate.workYears || "",
      degree: candidate.degree || "",
      currentCompany: candidate.workExperiences?.[0]?.compName || "",
      currentTitle: candidate.workExperiences?.[0]?.title || "",
      queryLabels: candidate.queryLabels || [],
      fitScore: candidate.fitScore,
      fitReasons: candidate.fitReasons || [],
      detailUrl: candidate.resumeUrl || "",
      message: buildTargetedMessage(candidate)
    }));

    const output = {
      generatedAt: new Date().toISOString(),
      dryRun: true,
      candidatePoolCount: ranked.length,
      topCandidates: dryCandidates,
      searchSummary: searchSummaries
    };
    fs.writeFileSync(JSON_PATH, JSON.stringify(output, null, 2));
    fs.writeFileSync(CSV_PATH, toCsv(dryCandidates));
    console.log(`Dry run complete. pool=${ranked.length}`);
    console.log(`JSON: ${JSON_PATH}`);
    console.log(`CSV: ${CSV_PATH}`);
    return;
  }

  const processed = [];
  let sentCount = 0;
  for (const candidate of ranked.slice(0, MAX_PROCESS)) {
    const message = buildTargetedMessage(candidate);
    const detailUrl = candidate.resumeUrl;
    if (!detailUrl) {
      processed.push({
        ...candidate,
        fitScore: candidate.fitScore,
        fitReasons: candidate.fitReasons,
        message,
        sendStatus: "skipped_no_detail_url"
      });
      continue;
    }

    console.log(`[${processed.length + 1}] ${candidate.name || "未知"} | score=${candidate.fitScore} | sending...`);
    let sendResult;
    try {
      sendResult = await runPageScript({
        tab: DETAIL_TAB,
        scriptPath: SEND_SCRIPT,
        args: {
          url: detailUrl,
          message,
          preferred_job_titles: ["Agent 产品经理", "AI产品经理", "B 端产品经理"]
        },
        maxAttempts: 4,
        pendingWaitMs: 2500
      });
    } catch (error) {
      sendResult = {
        sent: false,
        error: String(error)
      };
    }

    const record = {
      rank: processed.length + 1,
      name: candidate.name || "",
      city: candidate.city || "",
      expectCity: candidate.expectCity || "",
      expectTitle: candidate.expectTitle || "",
      expectSalary: candidate.expectSalary || "",
      workYears: candidate.workYears || "",
      degree: candidate.degree || "",
      currentCompany: candidate.workExperiences?.[0]?.compName || "",
      currentTitle: candidate.workExperiences?.[0]?.title || "",
      tags: (candidate.tags || []).join("|"),
      queryLabels: (candidate.queryLabels || []).join("|"),
      fitScore: candidate.fitScore,
      fitReasons: (candidate.fitReasons || []).join("|"),
      detailUrl,
      message,
      sendStatus: inferSendStatus(sendResult),
      actionPath: Array.isArray(sendResult?.actionPath) ? sendResult.actionPath.join("|") : "",
      chosenJob: sendResult?.chosenJob || "",
      sendError: sendResult?.error || "",
      candidateSummary: ""
    };
    processed.push(record);

    if (record.sendStatus === "sent" || record.sendStatus === "already_visible") {
      sentCount += 1;
    }

    persistProgress({
      generatedAt: new Date().toISOString(),
      targetCount: TARGET_COUNT,
      sentCount,
      processedCount: processed.length,
      searchSummary: searchSummaries,
      candidates: processed
    });

    console.log(`  -> ${record.sendStatus}${record.chosenJob ? ` | job=${record.chosenJob}` : ""}${record.sendError ? ` | err=${record.sendError}` : ""}`);
    if (sentCount >= TARGET_COUNT) {
      break;
    }
  }

  const output = {
    generatedAt: new Date().toISOString(),
    targetCount: TARGET_COUNT,
    sentCount,
    processedCount: processed.length,
    searchSummary: searchSummaries,
    candidates: processed
  };

  fs.writeFileSync(JSON_PATH, JSON.stringify(output, null, 2));
  fs.writeFileSync(CSV_PATH, toCsv(processed));

  console.log(`Done. sentCount=${sentCount}, processed=${processed.length}`);
  console.log(`JSON: ${JSON_PATH}`);
  console.log(`CSV: ${CSV_PATH}`);
}

function rankCandidates(candidates) {
  return candidates
    .map((candidate) => {
      const fit = scoreCandidate(candidate);
      return {
        ...candidate,
        fitScore: fit.score + (candidate.aggregateScore || 0),
        fitReasons: fit.reasons
      };
    })
    .filter((candidate) => candidate.fitScore >= 3)
    .sort((a, b) => {
      if (b.fitScore !== a.fitScore) return b.fitScore - a.fitScore;
      if ((b.matchedQueries || 0) !== (a.matchedQueries || 0)) return (b.matchedQueries || 0) - (a.matchedQueries || 0);
      return (b.rankingScore || 0) - (a.rankingScore || 0);
    });
}

function scoreCandidate(candidate) {
  const haystack = [
    candidate.expectTitle,
    candidate.city,
    candidate.expectCity,
    candidate.degree,
    candidate.workYears,
    ...(candidate.tags || []),
    ...(candidate.workExperiences || []).flatMap((item) => [item.compName, item.title]),
    ...(candidate.eduExperiences || []).flatMap((item) => [item.schoolName, item.major])
  ].filter(Boolean).join(" ").toLowerCase();

  const reasons = [];
  let score = 0;

  score += addScoreIfMatch(haystack, ["招聘", "ai招聘", "招聘系统", "招聘平台"], 12, "招聘领域经验", reasons);
  score += addScoreIfMatch(haystack, ["智联招聘", "科锐国际", "北森", "moka", "医脉同道"], 10, "招聘行业头部公司背景", reasons);
  score += addScoreIfMatch(haystack, ["agent", "智能体", "dify", "coze", "fastgpt", "rag", "大模型"], 10, "Agent/大模型经验", reasons);
  score += addScoreIfMatch(haystack, ["ai产品经理", "ai应用产品", "产品总监", "b端产品", "产品经理"], 6, "产品岗位匹配", reasons);
  score += addScoreIfMatch(haystack, ["hris", "ats", "hr saas", "人力数字化", "员工服务台", "人力信息系统"], 8, "HR SaaS/人力数字化经验", reasons);
  score += addScoreIfMatch(haystack, ["ai面试", "面试官", "寻人", "人才获取", "招聘自动化"], 8, "招聘自动化/AI面试经验", reasons);
  score += addScoreIfMatch(haystack, ["北京"], 4, "北京匹配", reasons);

  return {
    score,
    reasons: Array.from(new Set(reasons))
  };
}

function addScoreIfMatch(haystack, keywords, points, label, reasons) {
  const matched = keywords.some((keyword) => haystack.includes(keyword.toLowerCase()));
  if (!matched) return 0;
  reasons.push(label);
  return points;
}

function buildTargetedMessage(candidate) {
  const name = maskName(candidate.name || "你好");
  const signals = Array.from(new Set(candidate.fitReasons || [])).slice(0, 2);
  const signalText = signals.length
    ? `看到您在${signals.join("、")}这块的经历，`
    : "看了您的经历后，";

  const company = candidate.workExperiences?.[0]?.compName || "";
  const title = candidate.workExperiences?.[0]?.title || candidate.expectTitle || "产品方向";
  const companyText = company ? `尤其是您在${company}做${title}这段，` : "";

  return `${name}，${signalText}${companyText}我们这边在北京看招聘 Agent / AI 招聘产品方向的人选，感觉和您的背景比较契合，想和您聊聊具体机会，方便的话回我一下。`;
}

function maskName(name) {
  const text = String(name || "").trim();
  if (!text) return "你好";
  return text;
}

function inferSendStatus(sendResult) {
  if (!sendResult) return "failed";
  if (sendResult.sent) return "sent";
  if (sendResult.skipped && sendResult.skipReason === "custom_message_already_visible") return "already_visible";
  if (sendResult.skipped) return "skipped";
  return "failed";
}

function csvEscape(value) {
  const text = String(value == null ? "" : value);
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, "\"\"")}"`;
  }
  return text;
}

function toCsv(rows) {
  const headers = [
    "rank",
    "name",
    "city",
    "expectCity",
    "expectTitle",
    "expectSalary",
    "workYears",
    "degree",
    "currentCompany",
    "currentTitle",
    "tags",
    "queryLabels",
    "fitScore",
    "fitReasons",
    "detailUrl",
    "message",
    "sendStatus",
    "actionPath",
    "chosenJob",
    "sendError",
    "candidateSummary"
  ];

  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((header) => csvEscape(row[header])).join(","));
  }
  return `${lines.join("\n")}\n`;
}

function persistProgress(payload) {
  fs.writeFileSync(PROGRESS_JSON_PATH, JSON.stringify(payload, null, 2));
  fs.writeFileSync(PROGRESS_CSV_PATH, toCsv(payload.candidates || []));
}

main().catch((error) => {
  console.error(error.stack || String(error));
  process.exit(1);
});
