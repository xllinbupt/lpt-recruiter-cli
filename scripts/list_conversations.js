/* @meta
{
  "name": "lpt/list_conversations",
  "description": "Open recruiter IM from the inbound resume page and return normalized conversation summaries.",
  "domain": "lpt.liepin.com",
  "args": {
    "card_index": { "required": false, "description": "0-based inbound card index, defaults to 0" },
    "candidate_keyword": { "required": false, "description": "Optional keyword to choose the candidate card by visible text" },
    "page_url": { "required": false, "description": "Custom inbound page URL, defaults to https://lpt.liepin.com/resume/apply" },
    "timeout_ms": { "required": false, "description": "How long to wait for IM context requests, defaults to 12000" },
    "limit": { "required": false, "description": "Max conversations to return, defaults to 20" }
  },
  "readOnly": true
}
*/

async function run(args) {
  const pageUrl = args?.page_url || "https://lpt.liepin.com/resume/apply";
  const timeoutMs = Math.max(3000, parseInt(args?.timeout_ms || "12000", 10));
  const limit = Math.max(1, parseInt(args?.limit || "20", 10));

  if (!location.href.startsWith(pageUrl)) {
    location.href = pageUrl;
    return {
      pending: true,
      message: "Navigating to the inbound resume page, run again after the page finishes loading."
    };
  }

  installConversationProbe();

  const card = pickInboundCard({
    cardIndex: parseInt(args?.card_index || "0", 10),
    candidateKeyword: args?.candidate_keyword || ""
  });

  if (!card) {
    return {
      error: "Could not find a matching inbound candidate card.",
      currentUrl: location.href
    };
  }

  const baseline = window.__lptConversationProbe.logs.length;
  card.replyButton.click();

  const result = await waitForConversationList(baseline, timeoutMs);
  if (!result.ok) {
    return {
      error: result.error || "Timed out waiting for get-contact-list response.",
      candidatePreview: card.preview,
      currentUrl: location.href
    };
  }

  return {
    source: "page_xhr",
    currentUrl: location.href,
    candidatePreview: card.preview,
    contactListRequest: {
      url: result.contactList.url,
      method: result.contactList.method,
      body: decodeFormBody(result.contactList.body)
    },
    count: result.conversations.length,
    conversations: result.conversations.slice(0, limit),
    rawSummary: {
      totalCount: result.totalCount,
      hasMore: result.hasMore
    }
  };
}

function installConversationProbe() {
  if (window.__lptConversationProbe?.installed) {
    return;
  }

  const logs = [];
  const push = (entry) => {
    logs.push(entry);
    if (logs.length > 100) logs.shift();
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__lptConversationMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptConversationMeta || {};
    this.addEventListener("loadend", () => {
      const url = meta.url || "";
      if (!/get-contact-list|to-chat2|before-chat/.test(url)) return;

      push({
        url,
        method: meta.method || "POST",
        body: typeof body === "string" ? body : "",
        status: this.status,
        responseText: typeof this.responseText === "string" ? this.responseText : ""
      });
    });
    return originalSend.call(this, body);
  };

  window.__lptConversationProbe = {
    installed: true,
    logs
  };
}

function pickInboundCard(options) {
  const candidateKeyword = String(options.candidateKeyword || "").trim();
  const cardIndex = Number.isFinite(options.cardIndex) ? options.cardIndex : 0;

  const buttons = Array.from(document.querySelectorAll("button"))
    .filter((button) => (button.innerText || button.textContent || "").trim().includes("回复TA"));

  const cards = buttons.map((replyButton, index) => {
    const card = findCardContainer(replyButton);
    const rawText = ((card && card.innerText) || "").trim();
    return {
      index,
      replyButton,
      rawText,
      preview: rawText.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 12)
    };
  });

  if (candidateKeyword) {
    return cards.find((item) => item.rawText.includes(candidateKeyword)) || null;
  }

  return cards[cardIndex] || null;
}

function findCardContainer(replyButton) {
  let current = replyButton;
  while (current && current !== document.body) {
    const text = (current.innerText || "").trim();
    if (text.includes("回复TA") && text.includes("通过筛选")) return current;
    current = current.parentElement;
  }
  return replyButton.closest("li, article, section, div");
}

async function waitForConversationList(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptConversationProbe?.logs || [];
    const recent = logs.slice(startIndex);
    const contactList = recent.find((item) => item.url.includes("get-contact-list") && item.status === 200);
    if (contactList) {
      const parsed = parseConversationList(contactList);
      if (parsed) {
        return {
          ok: true,
          contactList,
          conversations: parsed.conversations,
          totalCount: parsed.totalCount,
          hasMore: parsed.hasMore
        };
      }
    }
    await sleep(250);
  }

  return {
    ok: false,
    error: "Timed out waiting for get-contact-list response."
  };
}

function parseConversationList(entry) {
  try {
    const json = JSON.parse(entry.responseText || "{}");
    const conversations = findConversationArray(json) || [];
    return {
      totalCount: findNumericValue(json, ["totalCount", "count", "total"], conversations.length),
      hasMore: Boolean(findAnyValue(json, ["hasMore", "more", "has_more"], false)),
      conversations: conversations.map(normalizeConversation)
    };
  } catch {
    return null;
  }
}

function findConversationArray(root) {
  const seen = new Set();
  const queue = [root];

  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);

    if (Array.isArray(node)) {
      if (node.length && node.every((item) => isConversationLike(item))) {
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

function isConversationLike(item) {
  if (!item || typeof item !== "object") return false;
  const keys = Object.keys(item);
  const hitCount = [
    "imId",
    "oppositeImId",
    "oppositeUserId",
    "userId",
    "lastMsg",
    "lastMessage",
    "msgTime",
    "contactName"
  ].filter((key) => keys.includes(key)).length;
  return hitCount >= 2;
}

function normalizeConversation(item) {
  const payload = parsePayload(pickFirst(item, ["payload", "lastPayload", "msgPayload"]));
  return {
    userId: pickFirst(item, ["userId", "uid"]),
    oppositeUserId: pickFirst(item, ["oppositeUserId", "oppositeUid", "usercId", "usercIdEncode"]),
    imId: pickFirst(item, ["imId"]),
    oppositeImId: pickFirst(item, ["oppositeImId"]),
    imUserType: pickFirst(item, ["imUserType"]),
    oppositeImUserType: pickFirst(item, ["oppositeImUserType"]),
    chatType: pickFirst(item, ["chatType"]),
    name: pickFirst(item, ["contactName", "resName", "name", "nickname"]),
    avatar: pickFirst(item, ["avatar", "headPic", "avatarUrl"]),
    lastMessageTime: pickFirst(item, ["msgTime", "lastMsgTime", "lastMessageTime"]),
    lastMessagePreview: payload?.bodies?.[0]?.msg || pickFirst(item, ["lastMsg", "lastMessage", "msg"]),
    unreadCount: pickFirst(item, ["unreadCount", "unread", "notReadCount"]),
    raw: item
  };
}

function findAnyValue(root, keys, fallback) {
  const seen = new Set();
  const queue = [root];

  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);

    if (Array.isArray(node)) {
      for (const item of node) queue.push(item);
      continue;
    }

    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(node, key)) {
        return node[key];
      }
    }

    for (const value of Object.values(node)) {
      queue.push(value);
    }
  }

  return fallback;
}

function findNumericValue(root, keys, fallback) {
  const value = findAnyValue(root, keys, fallback);
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return parseInt(value, 10);
  return fallback;
}

function parsePayload(payload) {
  if (!payload) return null;
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

function pickFirst(object, keys) {
  for (const key of keys) {
    if (object[key] != null && object[key] !== "") return object[key];
  }
  return null;
}

function decodeFormBody(body) {
  const params = new URLSearchParams(body);
  const decoded = {};
  for (const [key, value] of params.entries()) {
    decoded[key] = value;
  }
  return decoded;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}
