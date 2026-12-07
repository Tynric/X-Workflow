// Runs on https://x.com/compose/articles* to auto-fill Title, 5:2 Top Cover, and Rich-Text H2 Body (reliably once)
(function () {
  let hasAutoFilledThisSession = false;

  function dataUrlToBlob(dataUrl) {
    const arr = dataUrl.split(",");
    const mimeMatch = arr[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : "image/png";
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
  }

  function dataUrlToFile(dataUrl, filename) {
    const blob = dataUrlToBlob(dataUrl);
    return new File([blob], filename, { type: blob.type });
  }

  function downloadDataUrl(dataUrl, filename) {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function findTitleElement() {
    const candidates = Array.from(
      document.querySelectorAll(
        'textarea, input[type="text"], [contenteditable="true"]'
      )
    );
    return (
      candidates.find((el) => {
        const ph = (
          el.getAttribute("placeholder") ||
          el.getAttribute("aria-label") ||
          el.textContent ||
          ""
        ).toLowerCase();
        return (
          ph.includes("添加标题") ||
          ph.includes("add a title") ||
          ph.includes("title")
        );
      }) || candidates[0]
    );
  }

  function findBodyEditor() {
    const editables = Array.from(
      document.querySelectorAll('[contenteditable="true"], [role="textbox"]')
    );
    const titleEl = findTitleElement();
    const byHint = editables.find((el) => {
      if (el === titleEl) return false;
      const text = (
        el.getAttribute("aria-label") ||
        el.getAttribute("data-placeholder") ||
        el.textContent ||
        ""
      ).toLowerCase();
      return (
        text.includes("开始撰写") ||
        text.includes("start writing") ||
        text.includes("write") ||
        el.className.toString().includes("DraftEditor")
      );
    });
    return byHint || editables.find((el) => el !== titleEl) || null;
  }

  function fillTitle(title) {
    const el = findTitleElement();
    if (!el || !title) return false;
    el.focus();
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      const proto =
        el.tagName === "TEXTAREA"
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, title);
      else el.value = title;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    document.execCommand("selectAll", false);
    document.execCommand("insertText", false, title);
    return true;
  }

  function pasteRichBody(html, plain, forceManual) {
    const editor = findBodyEditor();
    if (!editor) return false;

    const fingerprint = (plain || "").trim().slice(0, 28);
    if (
      !forceManual &&
      fingerprint.length >= 10 &&
      (editor.textContent || "").includes(fingerprint)
    ) {
      return true;
    }

    editor.focus();
    const dt = new DataTransfer();
    if (html) dt.setData("text/html", html);
    if (plain) dt.setData("text/plain", plain);
    const pasteEvent = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    });
    editor.dispatchEvent(pasteEvent);
    return true;
  }

  function uploadTopCoverImage(coverDataUrl) {
    if (!coverDataUrl) return false;
    const inputs = Array.from(
      document.querySelectorAll('input[type="file"][accept*="image"]')
    );
    const target = inputs[0];
    if (!target) return false;
    const file = dataUrlToFile(coverDataUrl, "00-cover-5x2.png");
    const dt = new DataTransfer();
    dt.items.add(file);
    target.files = dt.files;
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function tryInsertBodyImages(images) {
    if (!images || !images.length) return true;
    const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
    const coverInput = inputs[0];
    const bodyInput = inputs.find((input) => input !== coverInput);
    if (!bodyInput || bodyInput === coverInput || typeof DataTransfer === "undefined") {
      return false;
    }
    try {
      const transfer = new DataTransfer();
      images.forEach((image, index) => {
        if (!image || !image.dataUrl) return;
        const filename = image.filename || `body-${index + 1}.png`;
        transfer.items.add(dataUrlToFile(image.dataUrl, filename));
      });
      if (!transfer.files.length) return false;
      bodyInput.files = transfer.files;
      bodyInput.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    } catch (err) {
      return false;
    }
  }

  function renderFloatingBar(payload, shouldAutoRun) {
    const existing = document.getElementById("x-workflow-autofill-bar");
    if (existing) existing.remove();

    const firstReplyLinks = Array.isArray(payload.firstReplyLinks)
      ? payload.firstReplyLinks.filter(Boolean)
      : [];

    const bar = document.createElement("div");
    bar.id = "x-workflow-autofill-bar";
    bar.style.cssText =
      "position:fixed;bottom:20px;right:20px;z-index:99999;background:#ffffff;border:1px solid #e4e4e7;border-radius:14px;padding:12px 14px;box-shadow:0 10px 30px rgba(0,0,0,0.14);font-family:-apple-system,sans-serif;font-size:12px;color:#18181b;display:flex;flex-direction:column;gap:8px;max-width:340px;";

    bar.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <strong style="font-size:12px;color:#4f46e5;">X-Workflow 填稿助手</strong>
        <button id="xwf-close" style="border:none;background:none;cursor:pointer;color:#71717a;font-size:14px;">×</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        <button id="xwf-all" style="background:#18181b;color:#fff;border:none;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:11px;font-weight:600;">手动全填</button>
        <button id="xwf-title" style="background:#f4f4f5;color:#18181b;border:1px solid #e4e4e7;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:11px;">填标题</button>
        <button id="xwf-body" style="background:#f4f4f5;color:#18181b;border:1px solid #e4e4e7;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:11px;">贴正文</button>
        ${
          payload.coverDataUrl
            ? `<button id="xwf-cover" style="background:#eef2ff;color:#4338ca;border:1px solid #c7d2fe;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:11px;font-weight:600;">传 5:2 封面</button>`
            : ""
        }
        ${
          firstReplyLinks.length > 0
            ? `<button id="xwf-links" style="background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:11px;font-weight:600;">复制首评链接 (${firstReplyLinks.length})</button>`
            : ""
        }
      </div>
      <div style="font-size:11px;color:#52525b;line-height:1.45;background:#fafafa;border:1px solid #f4f4f5;border-radius:8px;padding:6px 8px;">
        填入编辑器，配图可能需手动上传，需在 X 上自行点发布。
      </div>
      <div id="xwf-status" style="font-size:11px;color:#71717a;">准备中...</div>
    `;

    document.body.appendChild(bar);
    const statusEl = bar.querySelector("#xwf-status");

    const runAll = (forceManual) => {
      const okTitle = fillTitle(payload.title);
      const okBody = pasteRichBody(
        payload.bodyHtml,
        payload.bodyPlain,
        forceManual
      );
      const okCover = payload.coverDataUrl
        ? uploadTopCoverImage(payload.coverDataUrl)
        : true;
      const bodyImages = Array.isArray(payload.bodyImages) ? payload.bodyImages : [];
      const okImages = tryInsertBodyImages(bodyImages);
      const fullyAutomatic = Boolean(
        okTitle && okBody && okCover && okImages
      );
      statusEl.textContent = fullyAutomatic
        ? `标题、正文、封面和配图已填入。请在 X 上核对后点发布。`
        : bodyImages.length > 0 && !okImages
        ? "正文配图没有单独的上传位置，没有写入封面框。请手动上传正文图，再在 X 上点发布。"
        : "填入未完全自动：配图可能需手动上传，需在 X 上自行点发布";
      return { fullyAutomatic };
    };

    bar.querySelector("#xwf-close").onclick = () => bar.remove();
    bar.querySelector("#xwf-all").onclick = () => runAll(true);
    bar.querySelector("#xwf-title").onclick = () => {
      statusEl.textContent = fillTitle(payload.title)
        ? "已填入主标题 ✓"
        : "请先点一下「添加标题」再试";
    };
    bar.querySelector("#xwf-body").onclick = () => {
      statusEl.textContent = pasteRichBody(
        payload.bodyHtml,
        payload.bodyPlain,
        true
      )
        ? "已粘贴带 H2 小标题的正文 ✓"
        : "请先点一下「开始撰写」再试";
    };

    const coverBtn = bar.querySelector("#xwf-cover");
    if (coverBtn) {
      coverBtn.onclick = () => {
        const ok = uploadTopCoverImage(payload.coverDataUrl);
        if (ok) {
          statusEl.textContent = "已上传 5:2 封面 ✓";
        } else {
          downloadDataUrl(payload.coverDataUrl, "00-封面-5比2.png");
          statusEl.textContent = "已下载 00-封面-5比2.png，点顶部灰框上传即可";
        }
      };
    }

    const linksBtn = bar.querySelector("#xwf-links");
    if (linksBtn) {
      linksBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(firstReplyLinks.join("\n"));
          statusEl.textContent = `已复制 ${firstReplyLinks.length} 条首评出处链接 ✓`;
        } catch {
          statusEl.textContent = "复制失败，请检查浏览器剪贴板权限";
        }
      };
    }

    if (shouldAutoRun) {
      // Wait up to 6 seconds for X's React editor to finish mounting, then fill strictly ONCE
      let attempts = 0;
      const waitTimer = setInterval(() => {
        attempts += 1;
        const ready = Boolean(findBodyEditor());
        if (ready || attempts >= 15) {
          clearInterval(waitTimer);
          const result = runAll(false);
          if (result.fullyAutomatic) {
            chrome.storage.local.set({
              xWorkflowPendingArticle: {
                ...payload,
                autoFilled: true,
              },
            });
          }
        }
      }, 400);
    } else {
      statusEl.textContent = "已就绪（切换草稿不会重复自动填）";
    }
  }

  function initOnce() {
    if (!location.pathname.includes("/compose/articles")) return;
    chrome.storage.local.get("xWorkflowPendingArticle", (res) => {
      const payload = res.xWorkflowPendingArticle;
      if (!payload) return;
      if (Date.now() - (payload.pushedAt || 0) > 10 * 60 * 1000) return;

      const isFresh = Date.now() - (payload.pushedAt || 0) < 90 * 1000;
      const shouldAutoRun =
        !payload.autoFilled && isFresh && !hasAutoFilledThisSession;

      if (shouldAutoRun) {
        hasAutoFilledThisSession = true;
      }
      if (!document.getElementById("x-workflow-autofill-bar")) {
        renderFloatingBar(payload, shouldAutoRun);
      }
    });
  }

  setTimeout(initOnce, 500);
})();
