/* @meta
{
  "name": "lpt/prepare_send_im",
  "description": "Open recruiter IM from the inbound page and prepare the exact send-push payload without sending it.",
  "domain": "lpt.liepin.com",
  "args": {
    "message": { "required": true, "description": "Text message to prepare" },
    "card_index": { "required": false, "description": "0-based inbound card index, defaults to 0" },
    "candidate_keyword": { "required": false, "description": "Optional keyword to choose the candidate card by visible text" },
    "page_url": { "required": false, "description": "Custom inbound page URL, defaults to https://lpt.liepin.com/resume/apply" },
    "timeout_ms": { "required": false, "description": "How long to wait for IM context requests, defaults to 12000" }
  },
  "readOnly": true
}
*/

async function run(args) {
  if (!args || !args.message) {
    return { error: "Missing argument: message" };
  }

  const pageUrl = args.page_url || "https://lpt.liepin.com/resume/apply";
  const timeoutMs = Math.max(3000, parseInt(args.timeout_ms || "12000", 10));

  if (!location.href.startsWith(pageUrl)) {
    location.href = pageUrl;
    return {
      pending: true,
      message: "Navigating to the inbound resume page, run again after the page finishes loading."
    };
  }

  installImPrepareProbe();

  const card = pickInboundCard({
    cardIndex: parseInt(args.card_index || "0", 10),
    candidateKeyword: args.candidate_keyword || ""
  });
  if (!card) {
    return {
      error: "Could not find a matching inbound candidate card.",
      currentUrl: location.href
    };
  }

  const baseline = window.__lptImPrepareProbe.logs.length;
  card.replyButton.click();

  const context = await waitForImContext(baseline, timeoutMs);
  if (!context.ok) {
    return {
      error: context.error || "Timed out waiting for IM context.",
      candidatePreview: card.preview,
      currentUrl: location.href
    };
  }

  const prepared = buildSendPushPreview(context.chatInfo, args.message);

  return {
    source: "page_xhr",
    candidatePreview: card.preview,
    openChatRequest: {
      url: context.openChat.url,
      body: decodeFormBody(context.openChat.body)
    },
    chatInfo: context.chatInfo,
    sendPush: prepared,
    note: "This adapter only prepares the send-push request body. It does not send the message."
  };
}

function installImPrepareProbe() {
  if (window.__lptImPrepareProbe?.installed) {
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
    this.__lptImMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptImMeta || {};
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

  window.__lptImPrepareProbe = {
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
      card,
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

async function waitForImContext(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptImPrepareProbe?.logs || [];
    const recent = logs.slice(startIndex);
    const openChat = recent.find((item) => item.url.includes("to-chat2") && item.status === 200);
    const chatList = recent.find((item) => item.url.includes("chat-list") && item.status === 200);
    if (openChat && chatList) {
      const parsed = parseChatInfo(chatList);
      if (parsed) {
        return {
          ok: true,
          openChat,
          chatList,
          chatInfo: parsed
        };
      }
    }
    await sleep(250);
  }
  return { ok: false, error: "Timed out waiting for to-chat2/chat-list response." };
}

function parseChatInfo(chatListEntry) {
  try {
    const json = JSON.parse(chatListEntry.responseText || "{}");
    const list = json?.data?.list || [];
    const sample = list.find((item) => item && item.imId && item.oppositeImId && item.oppositeUserId) || list[0];
    if (!sample) return null;

    return {
      totalCount: json?.data?.totalCount || list.length,
      imUserType: sample.imUserType || "2",
      imId: sample.imId,
      imApp: "1",
      oppositeImId: sample.oppositeImId,
      oppositeUserId: sample.oppositeUserId,
      oppositeImUserType: sample.oppositeImUserType || "0",
      chatType: sample.chatType || "0",
      recentMessages: list.slice(0, 5).map(normalizeRecentMessage)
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

function buildSendPushPreview(chatInfo, message) {
  const payloadObject = {
    ext: {
      extType: 1,
      extBody: {
        bizType: "1",
        bizData: {
          quote: {}
        },
        bsData: {}
      }
    },
    bodies: [
      {
        msg: message,
        type: "txt"
      }
    ],
    push: "1"
  };

  const form = {
    imUserType: chatInfo.imUserType,
    imId: chatInfo.imId,
    imApp: chatInfo.imApp,
    save: "",
    count: "1",
    imClientId: generateClientId(),
    oppositeImId: chatInfo.oppositeImId,
    oppositeUserId: chatInfo.oppositeUserId,
    oppositeImUserType: chatInfo.oppositeImUserType,
    chatType: chatInfo.chatType,
    msgTime: String(Date.now()),
    msgType: "txt",
    payload: JSON.stringify(payloadObject)
  };

  return {
    url: "https://api-lpt.liepin.com/api/com.liepin.im.b.chat.send-push",
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8"
    },
    form,
    body: new URLSearchParams(form).toString(),
    payloadObject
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

function generateClientId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID().replace(/-/g, "");
  }
  return String(Date.now()) + Math.random().toString(16).slice(2, 18);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}
