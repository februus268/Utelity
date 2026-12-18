const endpoint = "https://api.hcmute.edu.vn:8443/youth-hcmute/rest/chuong-trinh/paging";
const pageSize = 50;
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

function text(value) {
    return typeof value === "string" ? value.trim() || null : null;
}

function timestamp(value) {
    if (typeof value !== "string" || !isoTimestamp.test(value)) return null;
    const milliseconds = Date.parse(value);
    return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
}

function link(value) {
    try {
        const url = new URL(value);
        return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
            ? url.href : null;
    } catch {
        return null;
    }
}

function descriptionText(description) {
    return description
        .replace(/&amp;|&#38;/gi, "&")
        .replace(/&nbsp;|&#160;/gi, " ")
        .replace(/<a\b[^>]*?\s+href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi,
            (_, double, single, bare, label) => {
                const href = link(double ?? single ?? bare);
                return href ? label + " " + href : label;
            })
        .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>/gi, "\n")
        .replace(/<\/?[a-z][a-z0-9]*(?:\s[^>]*|\/?)>/gi, "");
}

function descriptionDetails(description) {
    if (!description) return { rules_url: null, registration_url: null, event_time_text: null };

    let rules = null;
    let registration = null;
    const plain = descriptionText(description);
    const lines = plain.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const labelPattern = /^(thể lệ|(?:(?:form|link|đường link|đường dẫn|biểu mẫu|cách thức|hình thức|để)\s+)?đăng k[ýí]|registration(?: form| link)?|register)(?=$|[^\p{L}\p{N}])/iu;
    const urlPattern = /https?:\/\/[^\s<>"']+/i;
    const continuation = /^(?:[^\p{L}\p{N}]|tại đây|bấm vào đây|nhấn vào đây|here|link)*$/iu;
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index].replace(/^[^\p{L}\p{N}]*(?:\d+[.)]\s*)?/u, "");
        const label = line.match(labelPattern)?.[1];
        if (!label) continue;

        let match = line.match(urlPattern);
        if (!match && index + 1 < lines.length) {
            const next = lines[index + 1];
            const nextMatch = next.match(urlPattern);
            if (nextMatch && continuation.test(next.slice(0, nextMatch.index))) match = nextMatch;
        }
        if (!match) continue;
        let raw = match[0].replace(/[.,;!?*\]]+$/, "");
        if (raw.endsWith(")")) {
            const excess = (raw.match(/\)/g)?.length ?? 0) - (raw.match(/\(/g)?.length ?? 0);
            if (excess > 0) raw = raw.slice(0, -Math.min(excess, raw.match(/\)+$/)[0].length));
        }
        const url = link(raw);
        if (label.toLowerCase() === "thể lệ") rules ||= url;
        else registration ||= url;
    }
    const eventLine = plain.match(/^[^\p{L}\p{N}\r\n]*thời gian[ \t]*:[ \t]*([^\r\n]+)/imu)?.[1];
    const clock = "(?:[01]?\\d|2[0-3])(?:[gh:][0-5]\\d|[gh](?!\\d))";
    const eventTime = eventLine?.match(new RegExp(`\\b${clock}(?:\\s*(?:[-–—]|đến|tới)\\s*${clock})?\\b`, "i"))?.[0];
    return { rules_url: rules, registration_url: registration, event_time_text: eventTime ?? null };
}

function readEventSummary(record) {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
        throw new Error("Youth HCMUTE returned an invalid event");
    }
    const id = text(record.id);
    const title = text(record.tenChuongTrinh);
    if (!id || !title || typeof record.daDuyet !== "boolean" || typeof record.trangThai !== "boolean") {
        throw new Error("Youth HCMUTE returned an invalid event");
    }

    const eventWindow = record.thoiGianDienRa;
    const eventStart = timestamp(eventWindow?.thoiGianBatDau);
    if ((eventWindow != null && (typeof eventWindow !== "object" || Array.isArray(eventWindow)))
        || (eventWindow?.thoiGianBatDau != null && eventStart === null)) {
        throw new Error("Youth HCMUTE returned an invalid event start time");
    }
    return { id, title, eventStart, starts: Date.parse(eventStart) };
}

function normalizeEvent(record, { id, title, eventStart }) {
    const cover = text(record.anhBia);
    return {
        source: "youth_hcmute",
        source_event_id: id,
        title,
        announcement_url: link(record.linkTruyenThong),
        source_event_url: "https://youth.hcmute.edu.vn/?" + new URLSearchParams({ ct: id }),
        registration_starts_at: timestamp(record.thoiGianDangKy?.thoiGianBatDau),
        registration_ends_at: timestamp(record.thoiGianDangKy?.thoiGianKetThuc),
        event_starts_at: eventStart,
        event_ends_at: timestamp(record.thoiGianDienRa?.thoiGianKetThuc),
        participation_benefits: text(record.quyenLoiThamGia),
        cover_image_url: cover && /^[0-9a-f]{24}$/i.test(cover)
            ? `https://api.hcmute.edu.vn:8443/zuul/youth-hcmute/rest/file/view/${cover}` : null,
        ...descriptionDetails(text(record.moTa) ?? ""),
    };
}

export async function fetchYouthEvents(now, signal = AbortSignal.timeout(7000)) {
    const latest = new Map();
    let previousStart = Infinity;
    let pastCount = 0;
    let totalPages;

    for (let index = 0; ; index++) {
        signal.throwIfAborted();
        const params = new URLSearchParams({
            page: index, size: pageSize, search: "", sort: "desc", column: "thoiGianDienRa.thoiGianBatDau",
        });
        const response = await fetch(`${endpoint}?${params}`, {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json" },
            body: JSON.stringify({ search: "", nguoiTao: "" }),
            redirect: "error",
            signal,
        });
        if (!response.ok) throw new Error(`Youth HCMUTE returned HTTP ${response.status}`);
        const page = await response.json();
        signal.throwIfAborted();
        if (!Array.isArray(page?.content) || page.number !== index
            || !Number.isSafeInteger(page.totalPages) || page.totalPages < 0
            || (totalPages !== undefined && page.totalPages !== totalPages)
            || (page.totalPages === 0 && (index !== 0 || page.content.length > 0))
            || (page.totalPages > 0 && (index >= page.totalPages || page.content.length === 0))
            || (Object.hasOwn(page, "last") && page.last !== (index + 1 >= page.totalPages))) {
            throw new Error("Youth HCMUTE returned invalid pagination data");
        }
        totalPages = page.totalPages;

        for (const record of page.content) {
            const summary = readEventSummary(record);
            const { id, starts } = summary;
            if (Number.isFinite(starts)) {
                if (starts > previousStart) throw new Error("Youth HCMUTE returned dates out of order");
                previousStart = starts;
                if (starts <= now) pastCount++;
            }

            const updated = timestamp(record.lastModifiedDate) ?? timestamp(record.creationDate) ?? "";
            const current = latest.get(id);
            if (!current || updated >= current.updated) {
                const visible = record.daDuyet && record.trangThai && starts > now;
                // Keep hidden revisions for deduplication without parsing their unused public fields.
                latest.set(id, { updated, starts, event: visible ? normalizeEvent(record, summary) : null });
            }
        }

        // The API sorts by start time. Two elapsed starts confirm the cutoff without walking the archive.
        if (pastCount >= 2 || index + 1 >= page.totalPages) {
            return [...latest.values()].filter(entry => entry.event)
                .sort((a, b) => a.starts - b.starts || a.event.source_event_id.localeCompare(b.event.source_event_id))
                .map(entry => entry.event);
        }
    }
}
