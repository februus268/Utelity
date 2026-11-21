const eventsUrl = "https://utelity.onrender.com/events";
const refreshButton = document.querySelector("#refresh");
const eventList = document.querySelector("#events");
const filters = document.querySelector("#filters");
const filterButtons = filters.querySelectorAll("button");
let activeFilter = "all";
const statusLine = document.querySelector("#status");
const freshnessLine = document.querySelector("#freshness");
const snapshotKey = "utelity.events.snapshot.v1";
const vietnamDateTime = new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
});

const vietnamDate = new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeZone: "Asia/Ho_Chi_Minh",
});

function appendText(parent, tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    parent.append(element);
}

function addDate(item, label, value, sourceTime = "") {
    if (!value) return;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
        const suffix = sourceTime ? " · " + sourceTime : "";
        appendText(item, "p", label + " " + vietnamDate.format(date) + suffix);
    }
}

function addLink(parent, label, value, className = "") {
    if (!value) return;
    const url = URL.parse(value);
    if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
    const link = document.createElement("a");
    link.className = className;
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = label;
    parent.append(link);
}

const registrationGroups = {
    open: "Đang mở đăng ký",
    soon: "Sắp mở đăng ký",
    unknown: "Chưa rõ hạn đăng ký",
    closed: "Đã đóng đăng ký",
};

function registrationStatus(event, now) {
    const starts = Date.parse(event.registration_starts_at);
    const ends = Date.parse(event.registration_ends_at);
    if (Number.isFinite(starts) && Number.isFinite(ends) && ends < starts) return "unknown";
    if (Number.isFinite(ends) && ends <= now) return "closed";
    if (Number.isFinite(starts) && starts > now) return "soon";
    if (Number.isFinite(starts) && Number.isFinite(ends)) return "open";
    return "unknown";
}

function eventCard(event, status) {
    const item = document.createElement("li");
    item.className = "event";
    const body = document.createElement("div");
    body.className = "event-body";
    appendText(body, "h3", event.title);
    if (event.participation_benefits) {
        const benefits = document.createElement("p");
        benefits.className = "benefits";
        benefits.textContent = event.participation_benefits;
        body.append(benefits);
    }
    addDate(body, "Ngày diễn ra:", event.event_starts_at, event.event_time_text);
    if (status === "soon") addDate(body, "Mở đăng ký:", event.registration_starts_at);
    addDate(body, "Hạn đăng ký:", event.registration_ends_at);

    const links = document.createElement("div");
    links.className = "event-links";
    if (status === "open" || status === "unknown") {
        const buttonClass = status === "open" ? "registration-link" : "";
        addLink(links, "Mở form đăng ký", event.registration_url, buttonClass);
        if (!event.registration_url) {
            addLink(links, "Xem đăng ký trên Youth HCMUTE", event.source_event_url, buttonClass);
        }
    } else {
        addLink(links, "Xem sự kiện", event.source_event_url);
    }
    addLink(links, "Xem thể lệ", event.rules_url);
    addLink(links, "Xem thông báo", event.announcement_url);
    if (links.childElementCount) body.append(links);

    item.append(body);
    return item;
}

function renderEvents(events, now) {
    const grouped = {open: [], soon: [], unknown: [], closed: []};
    for (const event of events) {
        grouped[registrationStatus(event, now)].push(event);
    }

    for (const [status, label] of Object.entries(registrationGroups)) {
        if (activeFilter === "open" && status !== "open") continue;
        if (!grouped[status].length && status !== "open") continue;
        const section = document.createElement("section");
        section.className = "event-group group-" + status;
        const heading = document.createElement("h2");
        heading.className = "group-heading";
        heading.textContent = label;
        section.append(heading);
        if (grouped[status].length) {
            const list = document.createElement("ul");
            list.append(...grouped[status].map(event => eventCard(event, status)));
            section.append(list);
        } else {
            const message = document.createElement("p");
            message.className = "group-empty";
            message.textContent = "Hiện chưa có sự kiện nào đang mở đăng ký.";
            section.append(message);
        }
        eventList.append(section);
    }
}

function isEventList(events) {
    return Array.isArray(events) && events.every(event => event && typeof event.title === "string");
}

function readSnapshot() {
    try {
        const snapshot = JSON.parse(localStorage.getItem(snapshotKey));
        if (snapshot && isEventList(snapshot.events)
            && Number.isFinite(snapshot.fetchedAt) && snapshot.fetchedAt > 0
            && snapshot.fetchedAt <= Date.now()) {
            return snapshot;
        }
    } catch {
        // An unavailable or invalid cache does not block the API request.
    }
    return null;
}

let savedSnapshot = readSnapshot();
let snapshotState;

for (const button of filterButtons) {
    button.addEventListener("click", () => {
        activeFilter = button.dataset.filter;
        for (const option of filterButtons) {
            option.setAttribute("aria-pressed", String(option === button));
        }
        if (savedSnapshot) showSnapshot(savedSnapshot, snapshotState);
    });
}

function showSnapshot(snapshot, state) {
    snapshotState = state;
    const now = Date.now();
    const events = snapshot.events.filter(event => Date.parse(event.event_starts_at) > now);
    eventList.replaceChildren();
    filters.hidden = !events.length;
    eventList.hidden = !events.length;
    statusLine.hidden = Boolean(events.length);
    freshnessLine.hidden = false;
    freshnessLine.classList.toggle("is-stale", state === "stale");
    const updated = "Tải thành công lúc " + vietnamDateTime.format(snapshot.fetchedAt);
    if (state === "stale") {
        freshnessLine.textContent = "Đang xem dữ liệu cũ. " + updated;
        statusLine.textContent = "Bản lưu không có sự kiện sắp diễn ra.";
    } else if (state === "loading") {
        freshnessLine.textContent = "Đang cập nhật… " + updated;
        statusLine.textContent = "Đang kiểm tra sự kiện mới…";
    } else {
        freshnessLine.textContent = updated;
        statusLine.textContent = "Chưa có sự kiện để hiển thị.";
    }

    if (events.length) renderEvents(events, now);
}

async function fetchEvents(signal) {
    while (true) {
        const response = await fetch(eventsUrl, { signal });
        const contentType = response.headers.get("content-type") || "";
        if (response.ok && contentType.includes("application/json")) {
            const events = await response.json();
            if (!isEventList(events)) throw new Error("Expected an event list");
            return events;
        }
        const wakingUp = contentType.includes("text/html") && response.ok;
        const gatewayUnavailable = [502, 503, 504].includes(response.status)
            && !contentType.includes("application/json");
        if (!wakingUp && !gatewayUnavailable) throw new Error("Events request failed");
        await new Promise(resolve => setTimeout(resolve, 3000));
        signal.throwIfAborted();
    }
}

async function loadEvents() {
    refreshButton.disabled = true;
    if (savedSnapshot) {
        showSnapshot(savedSnapshot, "loading");
    } else {
        statusLine.hidden = false;
        statusLine.textContent = "Đang tải sự kiện…";
    }

    const startupNotice = setTimeout(() => {
        const message = "Máy chủ phản hồi chậm. Utelity vẫn đang chờ…";
        if (savedSnapshot) {
            freshnessLine.textContent = message + " Lần tải trước: "
                + vietnamDateTime.format(savedSnapshot.fetchedAt);
        } else {
            statusLine.textContent = message;
        }
    }, 8000);

    try {
        const events = await fetchEvents(AbortSignal.timeout(75000));
        savedSnapshot = { events, fetchedAt: Date.now() };
        showSnapshot(savedSnapshot, "fresh");
        try {
            localStorage.setItem(snapshotKey, JSON.stringify(savedSnapshot));
        } catch {
            // The current popup can still use the latest response.
        }
    } catch {
        if (savedSnapshot) {
            showSnapshot(savedSnapshot, "stale");
        } else {
            statusLine.textContent = "Không tải được sự kiện. Kiểm tra API Utelity rồi bấm Tải lại.";
        }
    } finally {
        clearTimeout(startupNotice);
        refreshButton.disabled = false;
    }
}

refreshButton.addEventListener("click", loadEvents);
loadEvents();
