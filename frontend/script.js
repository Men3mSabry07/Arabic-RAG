(() => {
  "use strict";

  /* ------------------------------- Config -------------------------------- */
  // Local FastAPI backend. The remote Gemma endpoint is never called directly.
  const BACKEND_URL = "http://127.0.0.1:8000";

  // `frontend/serve.py` serves this UI on port 8080 and proxies POST /chat to
  // the backend on the same origin (the backend currently sends no CORS
  // headers, so a cross-origin request would be blocked by the browser).
  const DEV_PROXY_PORT = "8080";
  const CHAT_ENDPOINT =
    window.location.port === DEV_PROXY_PORT ? "/chat" : `${BACKEND_URL}/chat`;

  // The backend waits up to 110 s for Gemma and the proxy waits 115 s.
  // Keep the browser timeout slightly longer so error responses can arrive first.
  const REQUEST_TIMEOUT_MS = 120000;
  const MAX_HISTORY_MESSAGES = 8;    // prior turns sent back to the API

  /* -------------------------------- Icons -------------------------------- */
  const SPARK_SVG = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.4c.7 5.1 2.5 6.9 7.6 7.6-5.1.7-6.9 2.5-7.6 7.6-.7-5.1-2.5-6.9-7.6-7.6 5.1-.7 6.9-2.5 7.6-7.6Z" fill="currentColor"/>
      <path d="M18.6 15.4c.3 2.1 1 2.8 3.1 3.1-2.1.3-2.8 1-3.1 3.1-.3-2.1-1-2.8-3.1-3.1 2.1-.3 2.8-1 3.1-3.1Z" fill="currentColor" opacity=".65"/>
    </svg>`;

  const CHEVRON_SVG = `
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
         stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6"/>
    </svg>`;

  const DOC_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/>
      <path d="M14 2v6h6M9 13h6M9 17h4"/>
    </svg>`;

  const COPY_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="12" height="12" rx="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </svg>`;

  const ALERT_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9"/>
      <path d="M12 7.5v5.5M12 16.5h.01"/>
    </svg>`;

  const REFRESH_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 0 1 15.3-6.4L21 8"/>
      <path d="M21 3v5h-5M21 12a9 9 0 0 1-15.3 6.4L3 16"/>
      <path d="M3 21v-5h5"/>
    </svg>`;

  /* --------------------------------- DOM --------------------------------- */
  const chatEl = document.getElementById("chat");
  const messagesEl = document.getElementById("messages");
  const emptyStateEl = document.getElementById("emptyState");
  const suggestionsEl = document.getElementById("suggestions");
  const formEl = document.getElementById("composerForm");
  const inputEl = document.getElementById("questionInput");
  const sendBtn = document.getElementById("sendBtn");
  const newChatBtn = document.getElementById("newChatBtn");

  /* -------------------------------- State -------------------------------- */
  let history = [];          // [{ role: "user" | "assistant", content: "..." }]
  let isBusy = false;        // a request is in flight
  let loadingTimer = null;
  let messageCounter = 0;

  /* ------------------------------- Errors -------------------------------- */
  class HttpError extends Error {
    constructor(status) {
      super(`HTTP ${status}`);
      this.status = status;
    }
  }

  /* ------------------------------- Helpers ------------------------------- */
  function createElement(html) {
    const template = document.createElement("template");
    template.innerHTML = html.trim();
    return template.content.firstElementChild;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function currentTime() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }

  /** Converts a plain answer (optionally markdown-ish) into safe HTML. */
  function formatAnswer(text) {
    const lines = escapeHtml(text).replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let listType = null;

    const closeList = () => {
      if (listType) {
        out.push(`</${listType}>`);
        listType = null;
      }
    };

    const inline = (value) => value.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

    for (const rawLine of lines) {
      const line = rawLine.trim();

      if (!line) {
        closeList();
        continue;
      }

      const bullet = line.match(/^[-*•]\s+(.*)$/);
      if (bullet) {
        if (listType !== "ul") {
          closeList();
          out.push("<ul>");
          listType = "ul";
        }
        out.push(`<li>${inline(bullet[1])}</li>`);
        continue;
      }

      const numbered = line.match(/^\d+[.)-]\s+(.*)$/);
      if (numbered) {
        if (listType !== "ol") {
          closeList();
          out.push("<ol>");
          listType = "ol";
        }
        out.push(`<li>${inline(numbered[1])}</li>`);
        continue;
      }

      closeList();

      const heading = line.match(/^#{1,4}\s+(.*)$/);
      if (heading) {
        out.push(`<h4>${inline(heading[1])}</h4>`);
        continue;
      }

      out.push(`<p>${inline(line)}</p>`);
    }

    closeList();
    return out.join("");
  }

  /** 0.8521 -> 85 (percent) or null when the score is missing. */
  function scorePercent(score) {
    const value = Number(score);
    if (!Number.isFinite(value)) return null;
    return Math.max(0, Math.min(100, Math.round(value * 100)));
  }

  function isNearBottom() {
    return chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 120;
  }

  function scrollToBottom() {
    chatEl.scrollTo({ top: chatEl.scrollHeight, behavior: "smooth" });
  }

  function autoResizeInput() {
    const maxHeight = 168;
    inputEl.style.height = "auto";
    const nextHeight = Math.min(inputEl.scrollHeight, maxHeight);
    inputEl.style.height = `${nextHeight}px`;
    inputEl.style.overflowY = inputEl.scrollHeight > maxHeight ? "auto" : "hidden";
  }

  function updateSendButton() {
    sendBtn.disabled = isBusy || inputEl.value.trim().length === 0;
  }

  function setBusy(busy) {
    isBusy = busy;
    newChatBtn.disabled = busy;
    document.body.classList.toggle("is-busy", busy);
    updateSendButton();
  }

  /* ----------------------------- Source cards ----------------------------- */
  function normalizeSources(sources) {
    if (!Array.isArray(sources)) return [];
    return sources
      .filter((source) => source && typeof source === "object")
      .map((source) => ({
        passage_id: typeof source.passage_id === "string" ? source.passage_id : "",
        chunk_text: typeof source.chunk_text === "string" ? source.chunk_text : "",
        score: Number(source.score),
      }));
  }

  function setSourceOpen(item, open) {
    item.classList.toggle("is-open", open);
    const head = item.querySelector(".source__head");
    if (head) head.setAttribute("aria-expanded", String(open));
  }

  function buildSourceItem(source, index, groupId) {
    const percent = scorePercent(source.score);
    const tone = percent === null ? "low" : percent >= 75 ? "high" : percent >= 60 ? "mid" : "low";
    const scoreLabel = percent === null ? "—" : `${percent}%`;
    const rawScore = Number.isFinite(source.score) ? source.score.toFixed(3) : "غير متوفرة";
    const bodyId = `${groupId}-source-${index}`;
    const passageId = source.passage_id || "بدون معرّف";

    const item = createElement(`
      <li class="source source--${tone}">
        <button type="button" class="source__head" aria-expanded="false" aria-controls="${bodyId}">
          <span class="source__index">${index}</span>
          <span class="source__info">
            <span class="source__label">مقطع مصدر ${index}</span>
            <span class="source__id" dir="ltr" title="${escapeHtml(passageId)}">${escapeHtml(passageId)}</span>
          </span>
          <span class="source__score source__score--${tone}" dir="ltr"
                title="درجة التشابه: ${escapeHtml(rawScore)}">${scoreLabel}</span>
          <span class="source__chevron" aria-hidden="true">${CHEVRON_SVG}</span>
        </button>
        <div class="source__bar" aria-hidden="true"><span style="width:${percent ?? 0}%"></span></div>
        <div class="source__body" id="${bodyId}">
          <div class="source__body-inner">
            <p class="source__text">${escapeHtml(source.chunk_text) || "لا يوجد نص لهذا المقطع."}</p>
          </div>
        </div>
      </li>
    `);

    const head = item.querySelector(".source__head");
    head.addEventListener("click", () => {
      setSourceOpen(item, !item.classList.contains("is-open"));
      updateToggleAllLabel(item.closest(".sources"));
    });

    return item;
  }

  function updateToggleAllLabel(sourcesEl) {
    if (!sourcesEl) return;
    const toggle = sourcesEl.querySelector(".sources__toggle");
    if (!toggle) return;
    const items = Array.from(sourcesEl.querySelectorAll(".source"));
    const allOpen = items.length > 0 && items.every((item) => item.classList.contains("is-open"));
    toggle.textContent = allOpen ? "طي الكل" : "إظهار الكل";
  }

  function buildSources(sources, groupId) {
    const section = createElement(`
      <section class="sources" aria-label="المصادر المسترجعة">
        <header class="sources__head">
          <h3 class="sources__title">
            ${DOC_SVG}
            <span>المصادر المسترجعة</span>
            <span class="sources__count">${sources.length}</span>
          </h3>
        </header>
        <ul class="sources__list"></ul>
      </section>
    `);

    const list = section.querySelector(".sources__list");
    const head = section.querySelector(".sources__head");

    if (sources.length === 0) {
      section.appendChild(
        createElement('<p class="sources__empty">لم تُعِد عملية الاسترجاع أي مقاطع مصدر لهذا السؤال.</p>')
      );
      list.remove();
      return section;
    }

    sources.forEach((source, index) => {
      list.appendChild(buildSourceItem(source, index + 1, groupId));
    });

    if (sources.length > 1) {
      const toggle = createElement(
        '<button type="button" class="sources__toggle">إظهار الكل</button>'
      );
      toggle.addEventListener("click", () => {
        const items = Array.from(list.querySelectorAll(".source"));
        const shouldOpen = items.some((item) => !item.classList.contains("is-open"));
        items.forEach((item) => setSourceOpen(item, shouldOpen));
        updateToggleAllLabel(section);
      });
      head.appendChild(toggle);
    }

    return section;
  }

  /* ------------------------------- Messages ------------------------------- */
  function appendUserMessage(text) {
    const message = createElement(`
      <article class="msg msg--user">
        <div class="msg__bubble">
          <p class="msg__text">${escapeHtml(text)}</p>
        </div>
      </article>
    `);
    messagesEl.appendChild(message);
    scrollToBottom();
  }

  function appendBotMessage(answer, sources) {
    const groupId = `msg-${++messageCounter}`;

    const message = createElement(`
      <article class="msg msg--bot">
        <div class="msg__avatar" aria-hidden="true">${SPARK_SVG}</div>
        <div class="msg__body">
          <div class="msg__meta">
            <span class="msg__author">المساعد</span>
            <time>${currentTime()}</time>
          </div>
          <div class="msg__bubble">
            <div class="answer"></div>
          </div>
          <div class="msg__actions">
            <button type="button" class="action-btn" data-action="copy">
              ${COPY_SVG}<span>نسخ الإجابة</span>
            </button>
          </div>
        </div>
      </article>
    `);

    message.querySelector(".answer").innerHTML = formatAnswer(answer);
    message.querySelector(".msg__bubble").appendChild(buildSources(sources, groupId));

    const copyBtn = message.querySelector('[data-action="copy"]');
    const copyLabel = copyBtn.querySelector("span");
    copyBtn.addEventListener("click", async () => {
      const copied = await copyText(answer);
      copyLabel.textContent = copied ? "تم النسخ" : "تعذّر النسخ";
      copyBtn.classList.toggle("is-done", copied);
      window.setTimeout(() => {
        copyLabel.textContent = "نسخ الإجابة";
        copyBtn.classList.remove("is-done");
      }, 2000);
    });

    messagesEl.appendChild(message);
  }

  function showLoading() {
    const startedAt = Date.now();

    const message = createElement(`
      <article class="msg msg--bot">
        <div class="msg__avatar" aria-hidden="true">${SPARK_SVG}</div>
        <div class="msg__body">
          <div class="msg__meta">
            <span class="msg__author">المساعد</span>
            <time>${currentTime()}</time>
          </div>
          <div class="msg__bubble loading" role="status">
            <span class="typing" aria-hidden="true"><span></span><span></span><span></span></span>
            <span class="loading__text">
              جارٍ البحث في المصادر وتوليد الإجابة…
              <span class="loading__elapsed">0 ث</span>
            </span>
          </div>
        </div>
      </article>
    `);

    messagesEl.appendChild(message);
    scrollToBottom();

    const elapsedEl = message.querySelector(".loading__elapsed");
    window.clearInterval(loadingTimer);
    loadingTimer = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      elapsedEl.textContent = `${seconds} ث`;
    }, 1000);

    return message;
  }

  function stopLoadingTimer() {
    window.clearInterval(loadingTimer);
    loadingTimer = null;
  }

  function appendErrorMessage(messageText, question) {
    const message = createElement(`
      <article class="msg msg--bot">
        <div class="msg__body">
          <div class="alert" role="alert">
            <span class="alert__icon" aria-hidden="true">${ALERT_SVG}</span>
            <div class="alert__content">
              <p class="alert__title">تعذّر الحصول على إجابة</p>
              <p class="alert__message">${escapeHtml(messageText)}</p>
              <div class="alert__actions">
                <button type="button" class="retry-btn">${REFRESH_SVG} إعادة المحاولة</button>
              </div>
            </div>
          </div>
        </div>
      </article>
    `);

    const retryBtn = message.querySelector(".retry-btn");
    retryBtn.addEventListener("click", () => {
      message.remove();
      sendQuestion(question, { appendUserBubble: false });
    });

    messagesEl.appendChild(message);
    scrollToBottom();
  }

  /* -------------------------------- Errors -------------------------------- */
  function describeError(error) {
    if (error && error.name === "AbortError") {
      return "انتهت مدة الانتظار قبل وصول الإجابة. قد يكون نموذج Gemma مشغولًا حاليًا؛ حاول مرة أخرى.";
    }

    if (error instanceof HttpError) {
      if (error.status === 422) {
        return "رفض الخادم صيغة الطلب (422). تأكد من إرسال الحقل question كنص غير فارغ.";
      }
      if (error.status === 404) {
        return "لم يتم العثور على المسار /chat على الخادم (404). تأكد من تشغيل الخادم الصحيح.";
      }
      if (error.status >= 500) {
        return `حدث خطأ داخل الخادم أثناء معالجة السؤال (${error.status}). تحقّق من سجل الخادم، فقد يكون الاتصال بنموذج Gemma متعطلًا.`;
      }
      return `أعاد الخادم استجابة غير متوقعة (${error.status}).`;
    }

    if (error && error.message === "INVALID_RESPONSE") {
      return "أعاد الخادم استجابة غير صالحة أو غير مكتملة، ولم يتم العثور على حقل الإجابة.";
    }

    if (error && error.message === "EMPTY_ANSWER") {
      return "وصلت استجابة فارغة من الخادم دون نص إجابة. حاول إعادة صياغة السؤال.";
    }

    if (error instanceof TypeError) {
      return `تعذّر الاتصال بالخادم المحلي على ${BACKEND_URL}. تأكد من تشغيله، ومن السماح بالطلبات من هذه الصفحة (CORS)، أو شغّل الواجهة عبر frontend/serve.py.`;
    }

    return "حدث خطأ غير متوقع أثناء إرسال السؤال. حاول مرة أخرى.";
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      /* fall through to the legacy approach */
    }

    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();

    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch (_) {
      copied = false;
    }
    area.remove();
    return copied;
  }

  /* ------------------------------- Sending -------------------------------- */
  async function sendQuestion(rawQuestion, options = {}) {
    const question = String(rawQuestion || "").trim();
    if (!question || isBusy) return;

    const { appendUserBubble = true } = options;

    emptyStateEl.hidden = true;
    if (appendUserBubble) appendUserMessage(question);

    inputEl.value = "";
    autoResizeInput();
    setBusy(true);

    // Only previous turns go into `history`; the current question is `question`.
    const payload = {
      question,
      history: history.slice(-MAX_HISTORY_MESSAGES),
    };

    const loadingMessage = showLoading();
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(CHAT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new HttpError(response.status);
      }

      let data;
      try {
        data = await response.json();
      } catch (_) {
        throw new Error("INVALID_RESPONSE");
      }

      const answer = typeof data.answer === "string" ? data.answer.trim() : "";
      if (!answer) throw new Error("EMPTY_ANSWER");

      const sources = normalizeSources(data.sources);
      const shouldStick = isNearBottom();

      loadingMessage.remove();
      appendBotMessage(answer, sources);
      if (shouldStick) scrollToBottom();

      history.push({ role: "user", content: question });
      history.push({ role: "assistant", content: answer });
    } catch (error) {
      loadingMessage.remove();
      appendErrorMessage(describeError(error), question);
      console.error("[chat] request failed:", error);
    } finally {
      window.clearTimeout(timeoutId);
      stopLoadingTimer();
      setBusy(false);
      inputEl.focus();
    }
  }

  /* ------------------------------- New chat ------------------------------- */
  function resetConversation() {
    if (isBusy) return;

    if (messagesEl.children.length > 0) {
      const confirmed = window.confirm("سيتم مسح الرسائل الحالية وبدء محادثة جديدة. هل تريد المتابعة؟");
      if (!confirmed) return;
    }

    messagesEl.innerHTML = "";
    history = [];
    inputEl.value = "";
    autoResizeInput();
    emptyStateEl.hidden = false;
    chatEl.scrollTo({ top: 0, behavior: "smooth" });
    updateSendButton();
    inputEl.focus();
  }

  /* ------------------------------- Events --------------------------------- */
  formEl.addEventListener("submit", (event) => {
    event.preventDefault();
    sendQuestion(inputEl.value);
  });

  inputEl.addEventListener("input", () => {
    autoResizeInput();
    updateSendButton();
  });

  inputEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!isBusy && inputEl.value.trim()) {
        formEl.requestSubmit();
      }
    }
  });

  newChatBtn.addEventListener("click", resetConversation);

  if (suggestionsEl) {
    suggestionsEl.addEventListener("click", (event) => {
      const button = event.target.closest(".suggestion");
      if (!button || isBusy) return;
      sendQuestion(button.dataset.question || button.textContent);
    });
  }

  /* --------------------------------- Init --------------------------------- */
  autoResizeInput();
  updateSendButton();
  inputEl.focus();
})();
