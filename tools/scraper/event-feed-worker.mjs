const feedKey = "public-events";

const submissionTitle = "Utelity - Submit Events";
const formPath = "/submit-event";
const formHeaders = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
};

const copy = {
    vi: {
        title: "Gửi sự kiện", intro: "Chia sẻ sự kiện của bạn với sinh viên qua Utelity.",
        form: "Thông tin sự kiện", post: "Link bài đăng Facebook", invite: "Mã mời Utelity",
        hint: "Dán link trực tiếp hoặc link chia sẻ của bài đăng công khai của khoa, CLB hoặc đơn vị tổ chức.",
        send: "Gửi sự kiện", sending: "Đang gửi…",
        received: "Utelity đã nhận link và sẽ kiểm tra trước khi hiển thị.",
        unavailable: "Form chưa được kích hoạt.", format: "Định dạng gửi chưa hợp lệ.",
        missing: "Vui lòng điền link và mã mời.", large: "Dữ liệu gửi quá dài.",
        invalidInvite: "Mã mời chưa đúng.", invalidPost: "Hãy dán link bài đăng Facebook hoặc video công khai (ví dụ /posts/, /videos/, /reel/, /share/p/, /share/r/).",
    },
    en: {
        title: "Submit an event", intro: "Share your event with students through Utelity.",
        form: "Event details", post: "Facebook post link", invite: "Utelity invite code",
        hint: "Paste a direct or share link to a public post from the faculty, club, or organizer.",
        send: "Submit event", sending: "Submitting…",
        received: "Utelity received your link and will review it before listing the event.",
        unavailable: "Submissions are currently unavailable.", format: "Unsupported submission format.",
        missing: "Enter the post link and invite code.", large: "The submission is too large.",
        invalidInvite: "The invite code is incorrect.", invalidPost: "Use a public Facebook post or video link (for example /posts/, /videos/, /reel/, /share/p/, or /share/r/).",
    },
};

function submissionPage(message = "", status = 200, language = "vi") {
    const t = copy[language];
    const next = language === "vi" ? "en" : "vi";
    const nonce = crypto.randomUUID();
    const html = `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${submissionTitle}</title>
<link rel="icon" type="image/png" sizes="32x32" href="data:image/png;base64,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">
<style>
:root{color-scheme:light;--navy:#102e63;--blue:#174eaa;--ink:#152842;--muted:#435776;--line:#d5e1f1;--ease:cubic-bezier(.2,.8,.2,1);font:16px/1.5 "Segoe UI",system-ui,sans-serif;background:#edf3fc;color:var(--ink)}
*{box-sizing:border-box}
body{margin:0}
.shell{width:min(100% - 2rem,66rem);margin-inline:auto}
.hero{background:radial-gradient(ellipse at 86% 8%,#245498 0,transparent 53%),var(--navy);color:#f8fbff}
.top{display:flex;justify-content:space-between;align-items:center;padding-block:1.25rem;border-bottom:1px solid #7198cf55}
.brand{display:block;width:144px;height:auto}
.language{color:inherit;text-decoration:none;border:1px solid #91b4e5;border-radius:.65rem;padding:.55rem .8rem;font-weight:700;min-width:3rem;text-align:center}
.language:hover{background:#ffffff1c}
.hero-copy{padding:clamp(2rem,7vw,5rem) 0 clamp(3.7rem,8vw,6rem);animation:enter .48s var(--ease) both}
h1,h2,p{margin:0}
h1{font-size:clamp(2.45rem,7vw,4.75rem);line-height:1.04;letter-spacing:-.055em}
.intro{margin-top:1rem;color:#dceaff;font-size:clamp(1rem,2vw,1.2rem);max-width:38ch}
.card{position:relative;max-width:43rem;margin:-2rem auto 3rem;padding:clamp(1.2rem,4vw,2.5rem);border:1px solid var(--line);background:#fff;border-radius:1.25rem;box-shadow:0 1rem 3rem #102e6312;animation:enter .52s .08s var(--ease) both}
h2{font-size:1.4rem;letter-spacing:-.025em}
.hint{color:var(--muted);font-size:.9rem}
form{display:grid;gap:1.25rem;margin-top:1.6rem}
label{display:block;font-weight:650;margin-bottom:.4rem}
input,button{font:inherit;width:100%;min-height:3rem;border-radius:.65rem}
input{padding:.75rem;border:1px solid #aebfd7;color:var(--ink);background:#f8fbff}
input:focus{border-color:var(--blue);background:#fff}
.hint{margin-top:.4rem}
button{display:flex;align-items:center;justify-content:center;gap:.65rem;border:0;padding:.75rem 1rem;background:var(--blue);color:#fff;font-weight:700;cursor:pointer;transition:transform .18s var(--ease),background .18s var(--ease),box-shadow .18s var(--ease)}
button:hover:enabled{background:#103d87;transform:translateY(-2px);box-shadow:0 .4rem 1rem #102e632e}
button:active:enabled{transform:translateY(0)}
button:disabled{cursor:wait}
:focus-visible{outline:2px solid #3276dc;outline-offset:4px}
.language:focus-visible{outline-color:#dceaff}
.spinner{display:none;width:1rem;height:1rem;border:2px solid #ffffff70;border-top-color:white;border-radius:50%}
form[aria-busy="true"] .spinner{display:block;animation:spin .75s linear infinite}
.notice{margin-top:1.15rem;padding:.8rem 1rem;border:1px solid #b7cfee;border-radius:.65rem;background:#edf5ff;color:#173e7b;animation:enter .28s var(--ease) both}
.notice.error{background:#fff3e6;color:#753800;border-color:#f2cca7}
@keyframes enter{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
@keyframes spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<header class="hero">
  <div class="shell">
    <div class="top">
      <img class="brand" src="data:image/png;base64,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" alt="Utelity">
      <a class="language" href="${formPath}?lang=${next}${message === "received" ? "&amp;submitted=1" : ""}" hreflang="${next}" lang="${next}" aria-label="${next === "en" ? "Switch to English" : "Chuyển sang tiếng Việt"}">${next.toUpperCase()}</a>
    </div>
    <div class="hero-copy">
      <h1 data-copy="title">${t.title}</h1>
      <p class="intro" data-copy="intro">${t.intro}</p>
    </div>
  </div>
</header>
<main class="shell">
  <section class="card" aria-labelledby="form-title">
    <h2 id="form-title" data-copy="form">${t.form}</h2>
    ${message ? `<p class="notice${status >= 400 ? " error" : ""}" role="${status >= 400 ? "alert" : "status"}" data-copy="${message}">${t[message]}</p>` : ""}
    <form method="post" action="${formPath}?lang=${language}">
      <div>
        <label for="post" data-copy="post">${t.post}</label>
        <input id="post" type="url" name="post" required maxlength="500" inputmode="url" aria-describedby="post-hint">
        <p id="post-hint" class="hint" data-copy="hint">${t.hint}</p>
      </div>
      <div>
        <label for="invite" data-copy="invite">${t.invite}</label>
        <input id="invite" type="password" name="invite" required maxlength="128" autocomplete="off">
      </div>
      <button type="submit"><span class="spinner" aria-hidden="true"></span><span data-copy="send">${t.send}</span></button>
    </form>
  </section>
</main>
<script nonce="${nonce}">
const translations = ${JSON.stringify(copy)};
const switchLanguage = document.querySelector(".language");
const form = document.querySelector("form");
const submit = form.querySelector("button");
const label = submit.querySelector("[data-copy]");

switchLanguage.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (submit.disabled) return;
    const language = switchLanguage.hreflang;
    const next = language === "vi" ? "en" : "vi";
    const strings = translations[language];
    document.documentElement.lang = language;
    document.querySelectorAll("[data-copy]").forEach(element => {
        element.textContent = strings[element.dataset.copy];
    });
    form.action = "${formPath}?lang=" + language;
    const confirmation = new URL(location.href).searchParams.get("submitted") === "1" ? "&submitted=1" : "";
    switchLanguage.href = "${formPath}?lang=" + next + confirmation;
    switchLanguage.hreflang = next;
    switchLanguage.lang = next;
    switchLanguage.textContent = next.toUpperCase();
    switchLanguage.setAttribute("aria-label", next === "en" ? "Switch to English" : "Chuyển sang tiếng Việt");
    history.replaceState(null, "", form.action + confirmation);
});

form.addEventListener("submit", event => {
    if (submit.disabled) {
        event.preventDefault();
        return;
    }
    submit.disabled = true;
    form.setAttribute("aria-busy", "true");
    label.textContent = translations[document.documentElement.lang].sending;
});

window.addEventListener("pageshow", () => {
    submit.disabled = false;
    form.removeAttribute("aria-busy");
    label.textContent = translations[document.documentElement.lang].send;
});
</script>
</body>
</html>`;
    return new Response(html, {
        status,
        headers: {
            ...formHeaders,
            "Content-Security-Policy": formHeaders["Content-Security-Policy"] + `; img-src data:; script-src 'nonce-${nonce}'`,
        },
    });
}

function submissionPostUrl(value) {
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || !["www.facebook.com", "facebook.com", "m.facebook.com"].includes(url.host)
            || url.username || url.password) return null;
        const share = url.pathname.match(/^\/share\/([pr])\/([A-Za-z0-9]+)\/?$/);
        if (share) return `https://www.facebook.com/share/${share[1]}/${share[2]}/`;
        const reel = url.pathname.match(/^\/reel\/([0-9]+)\/?$/);
        if (reel) return `https://www.facebook.com/reel/${reel[1]}/`;
        const match = url.pathname.match(/^\/([A-Za-z0-9._-]+)\/(posts|permalink|videos)\/([A-Za-z0-9]+)\/?$/);
        return match ? `https://www.facebook.com/${match[1].toLowerCase()}/${match[2]}/${match[3]}/` : null;
    } catch {
        return null;
    }
}

async function receiveSubmission(request, env) {
    const params = new URL(request.url).searchParams;
    const language = params.get("lang") === "en" ? "en" : "vi";
    const page = (message, status) => submissionPage(message, status, language);
    if (!env.SUBMISSION_INVITE_CODE) return page("unavailable", 503);
    if (request.method === "GET") return page(params.get("submitted") === "1" ? "received" : "");
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
    if (!(request.headers.get("content-type") || "").startsWith("application/x-www-form-urlencoded")) {
        return page("format", 415);
    }

    const reader = request.body?.getReader();
    if (!reader) return page("missing", 400);
    const decoder = new TextDecoder();
    let body = "";
    let size = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) {
            await reader.cancel();
            return page("large", 413);
        }
        body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    const form = new URLSearchParams(body);
    if (form.get("invite") !== env.SUBMISSION_INVITE_CODE) {
        return page("invalidInvite", 403);
    }
    const url = submissionPostUrl(form.get("post"));
    if (!url) return page("invalidPost", 400);
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
    const key = "submission:" + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    if (await env.EVENT_FEED.get(key) === null) {
        await env.EVENT_FEED.put(key, "pending", { expirationTtl: 7 * 86400, metadata: { url } });
    }
    return new Response(null, {
        status: 303,
        headers: { Location: `${formPath}?lang=${language}&submitted=1`, "Cache-Control": "no-store" },
    });
}

export default {
    async fetch(request, env) {
        const path = new URL(request.url).pathname;
        if (path === formPath) return receiveSubmission(request, env);
        if (path !== "/events") return new Response("Not found", { status: 404 });
        if (request.method !== "GET") {
            return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
        }

        const body = await env.EVENT_FEED.get(feedKey);
        if (!body) return Response.json({ error: "Feed has not been published" }, { status: 503 });
        return new Response(body, {
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-cache",
                "Access-Control-Allow-Origin": "*",
            },
        });
    },
};
