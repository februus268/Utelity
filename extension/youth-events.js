const endpoint = "https://api.hcmute.edu.vn:8443/youth-hcmute/rest/chuong-trinh/paging";
const pageSize = 10;
const pageLimit = 20;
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

function descriptionDetails(description) {
    let rules = null;
    let registration = null;
    const labeledLink = /^[^\p{L}\p{N}\r\n]*(thể lệ|(?:form|link|đường dẫn) đăng ký|đăng ký(?: tham gia)?|cách thức đăng ký)[^:\r\n]*:[ \t]*(?:\r?\n[ \t]*)?(https?:\/\/[^\s<>]+)/gimu;
    for (const [, label, raw] of description.matchAll(labeledLink)) {
        const url = link(raw.replace(/[.,;!?)*\]]+$/, ""));
        if (label.toLowerCase() === "thể lệ") rules ||= url;
        else registration ||= url;
    }
    const eventLine = description.match(/^[^\p{L}\p{N}\r\n]*thời gian[ \t]*:[ \t]*([^\r\n]+)/imu)?.[1];
    const clock = "(?:[01]?\\d|2[0-3])(?:[gh:][0-5]\\d|[gh](?!\\d))";
    const eventTime = eventLine?.match(new RegExp(`\\b${clock}(?:\\s*(?:[-–—]|đến|tới)\\s*${clock})?\\b`, "i"))?.[0];
    return { rules_url: rules, registration_url: registration, event_time_text: eventTime ?? null };
}

function normalizeEvent(record) {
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

export async function fetchYouthEvents(now, signal) {
    const latest = new Map();
    let previousStart = Infinity;
    let pastCount = 0;

    for (let index = 0; index < pageLimit; index++) {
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
        if (!Array.isArray(page?.content) || page.number !== index
            || !Number.isInteger(page.totalPages) || page.totalPages < 0
            || (page.totalPages === 0 && (index !== 0 || page.content.length > 0))
            || (page.totalPages > 0 && (index >= page.totalPages || page.content.length === 0))
            || (Object.hasOwn(page, "last") && page.last !== (index + 1 >= page.totalPages))) {
            throw new Error("Youth HCMUTE returned invalid pagination data");
        }

        for (const record of page.content) {
            if (!record || typeof record !== "object" || Array.isArray(record)) {
                throw new Error("Youth HCMUTE returned an invalid event");
            }
            const event = normalizeEvent(record);
            const starts = Date.parse(event.event_starts_at);
            if (Number.isFinite(starts)) {
                if (starts > previousStart) throw new Error("Youth HCMUTE returned dates out of order");
                previousStart = starts;
                if (starts <= now) pastCount++;
            }

            const updated = timestamp(record.lastModifiedDate) ?? timestamp(record.creationDate) ?? "";
            const current = latest.get(event.source_event_id);
            if (!current || updated >= current.updated) {
                latest.set(event.source_event_id, {
                    event, updated, visible: record.daDuyet === true && record.trangThai === true && starts > now,
                });
            }
        }

        // The API sorts by start time. Two elapsed starts confirm the cutoff without walking the archive.
        if (pastCount >= 2 || index + 1 >= page.totalPages) {
            return [...latest.values()].filter(entry => entry.visible).map(entry => entry.event)
                .sort((a, b) => Date.parse(a.event_starts_at) - Date.parse(b.event_starts_at)
                    || a.source_event_id.localeCompare(b.source_event_id));
        }
    }
    throw new Error("Youth HCMUTE catalog exceeded the page limit");
}
