const feedKey = "public-events";

const pilotPage = "faeteam.hcmute";
const formPath = "/submit-event";
const formHeaders = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
};

function submissionPage(message = "", status = 200) {
    const html = `<!doctype html><html lang="vi"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Gửi bài sự kiện · Utelity</title>
<style>body{font:1rem/1.5 system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1rem}label{display:block;margin:1rem 0}input{display:block;width:100%;box-sizing:border-box;padding:.65rem;font:inherit}button{padding:.65rem 1rem;font:inherit}</style>
<main><h1>Gửi bài sự kiện</h1><p>Form thử nghiệm dành cho FAE Team HCMUTE.</p>
${message ? `<p role="status">${message}</p>` : ""}
<form method="post" action="/submit-event">
<label>Link bài Facebook công khai<input type="url" name="post" required maxlength="500"></label>
<label>Mã mời Utelity<input type="password" name="invite" required maxlength="128"></label>
<button type="submit">Gửi bài</button></form></main></html>`;
    return new Response(html, { status, headers: formHeaders });
}

function pilotPostUrl(value) {
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || !["www.facebook.com", "facebook.com", "m.facebook.com"].includes(url.host)
            || url.username || url.password) return null;
        const match = url.pathname.match(/^\/faeteam\.hcmute\/posts\/([a-z0-9]+)\/?$/i);
        return match ? `https://www.facebook.com/${pilotPage}/posts/${match[1]}/` : null;
    } catch {
        return null;
    }
}

async function receiveSubmission(request, env) {
    if (!env.SUBMISSION_INVITE_CODE) return submissionPage("Form chưa được kích hoạt.", 503);
    if (request.method === "GET") return submissionPage();
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
    if (!(request.headers.get("content-type") || "").startsWith("application/x-www-form-urlencoded")) {
        return submissionPage("Định dạng gửi chưa hợp lệ.", 415);
    }

    const reader = request.body?.getReader();
    if (!reader) return submissionPage("Vui lòng điền link và mã mời.", 400);
    const decoder = new TextDecoder();
    let body = "";
    let size = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) {
            await reader.cancel();
            return submissionPage("Dữ liệu gửi quá dài.", 413);
        }
        body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    const form = new URLSearchParams(body);
    if (form.get("invite") !== env.SUBMISSION_INVITE_CODE) {
        return submissionPage("Mã mời chưa đúng.", 403);
    }
    const url = pilotPostUrl(form.get("post"));
    if (!url) return submissionPage("Hãy dán link bài đăng trực tiếp từ FAE Team HCMUTE.", 400);
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
    const key = "submission:" + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    if (await env.EVENT_FEED.get(key) === null) {
        await env.EVENT_FEED.put(key, "pending", { expirationTtl: 7 * 86400, metadata: { url } });
    }
    return submissionPage("Đã nhận link. Utelity sẽ kiểm tra trước khi hiển thị.");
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
