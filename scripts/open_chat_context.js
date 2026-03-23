/* @meta
{
  "name": "lpt/open_chat_context",
  "description": "Open recruiter IM from the inbound resume page and return a reusable chat context.",
  "domain": "lpt.liepin.com",
  "args": {
    "card_index": { "required": false, "description": "0-based inbound card index, defaults to 0" },
    "candidate_keyword": { "required": false, "description": "Optional keyword to choose the candidate card by visible text" },
    "page_url": { "required": false, "description": "Custom inbound page URL, defaults to https://lpt.liepin.com/resume/apply" },
    "timeout_ms": { "required": false, "description": "How long to wait for IM context requests, defaults to 12000" }
  },
  "readOnly": true
}
*/

async function run(args) {
  const pageUrl = args?.page_url || "https://lpt.liepin.com/resume/apply";
  const timeoutMs = Math.max(3000, parseInt(args?.timeout_ms || "12000", 10));

  if (!location.href.startsWith(pageUrl)) {
    location.href = pageUrl;
    return {
      pending: true,
      message: "Navigating to the inbound resume page, run again after the page finishes loading."
    };
  }

  installChatContextProbe();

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

  const baseline = window.__lptOpenChatProbe.logs.length;
  card.replyButton.click();

  const context = await waitForChatContext(baseline, timeoutMs);
  if (!context.ok) {
    return {
      error: context.error || "Timed out waiting for IM context.",
      candidatePreview: card.preview,
      currentUrl: location.href
    };
  }

  return {
    source: "page_xhr",
    currentUrl: location.href,
    candidatePreview: card.preview,
    openChatRequest: {
      url: context.openChat.url,
      method: context.openChat.method,
      body: decodeFormBody(context.openChat.body)
    },
    chatInfo: context.chatInfo
  };
}

function installChatContextProbe() {
  if (window.__lptOpenChatProbe?.installed) {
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
    this.__lptOpenChatMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptOpenChatMeta || {};
    this.addEventListener("loadend", () => {
      const url = meta.url || "";
      if (!/to-chat2|chat-list|get-contact-list|before-chat/.test(url)) return;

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

  window.__lptOpenChatProbe = {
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

async function waitForChatContext(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptOpenChatProbe?.logs || [];
    const recent = logs.slice(startIndex);
    const openChat = recent.find((item) => item.url.includes("to-chat2") && item.status === 200);
    const chatList = recent.find((item) => item.url.includes("chat-list") && item.status === 200);
    if (openChat && chatList) {
      const parsed = parseChatInfo(chatList);
      if (parsed) {
        return {
          ok: true,
          openChat,
          chatInfo: parsed
        };
      }
    }
    await sleep(250);
  }
  return {
    ok: false,
    error: "Timed out waiting for to-chat2/chat-list response."
  };
}

function parseChatInfo(chatListEntry) {
  try {
    const json = JSON.parse(chatListEntry.responseText || "{}");
    const list = json?.data?.list || [];
    const sample = list.find((item) => item && item.imId && item.oppositeImId && item.oppositeUserId) || list[0];
    if (!sample) return null;

    const firstPayload = parsePayload(sample.payload);

    return {
      totalCount: json?.data?.totalCount || list.length,
      imUserType: sample.imUserType || "2",
      imId: sample.imId,
      imApp: "1",
      oppositeImId: sample.oppositeImId,
      oppositeUserId: sample.oppositeUserId,
      oppositeImUserType: sample.oppositeImUserType || "0",
      chatType: sample.chatType || "0",
      lastMessageId: sample.msgId || null,
      lastMessageTime: sample.msgTime || null,
      firstPayload,
      recentMessages: list.slice(0, 10).map(normalizeRecentMessage)
    };
  } catch {
    return null;
  }
}

function normalizeRecentMessage(item) {
  const payload = parsePayload(item.payload);
  return {
    msgId: item.msgId || null,
    msgType: item.msgType || null,
    direction: item.direction || null,
    msgTime: item.msgTime || null,
    preview: payload?.bodies?.[0]?.msg || item.msg || null
  };
}

function parsePayload(payload) {
  if (!payload) return null;
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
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
