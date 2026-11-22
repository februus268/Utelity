import { eventCutoff, eventIdentity, fetchEventSnapshot, isEventList, refreshError } from "./events-api.js";

const refreshButton = document.querySelector("#refresh");
const eventList = document.querySelector("#events");
const filters = document.querySelector("#filters");
const filterButtons = filters.querySelectorAll("button");
let activeFilter = "all";
const statusLine = document.querySelector("#status");
const freshnessLine = document.querySelector("#freshness");
const snapshotKey = "utelity.events.snapshot.v1";
const languageButton = document.querySelector("#language");
const languageKey = "utelity.language";
const messages = {
    vi: {
        locale: "vi-VN", switchTo: "Chuyển sang tiếng Anh", refresh: "Tải lại",
        heading: "Sự kiện sinh viên", all: "Tất cả", filterLabel: "Lọc sự kiện",
        eventListLabel: "Danh sách sự kiện", open: "Đang mở đăng ký",
        soon: "Sắp mở đăng ký", unknown: "Chưa rõ hạn đăng ký", closed: "Đã đóng đăng ký",
        eventDate: "Ngày diễn ra:", opens: "Mở đăng ký:", deadline: "Hạn đăng ký:",
        form: "Mở form đăng ký", portal: "Xem đăng ký trên Youth HCMUTE",
        details: "Xem sự kiện", rules: "Xem thể lệ", announcement: "Xem thông báo",
        noOpen: "Hiện chưa có sự kiện nào đang mở đăng ký.",
        lastLoaded: "Tải thành công lúc", dataGenerated: "Dữ liệu tạo lúc", requestedAt: "Bấm tải lại lúc", refreshFailed: "Tải lại không thành công.",
        failureReasons: { timeout: "Máy chủ chưa phản hồi trong 30 giây.", network: "Không kết nối được tới API.", server: "API đang báo lỗi.", payload: "API trả dữ liệu không đúng định dạng." }, unchanged: "Đã kiểm tra. Danh sách chưa thay đổi.", stale: "Đang xem dữ liệu cũ.",
        staleEmpty: "Bản lưu không có sự kiện sắp diễn ra.",
        updating: "Đang cập nhật…", checking: "Đang kiểm tra sự kiện mới…",
        empty: "Chưa có sự kiện để hiển thị.", loading: "Đang tải sự kiện…",
        slow: "Máy chủ phản hồi chậm. Utelity vẫn đang chờ…",
        previous: "Lần tải trước:", error: "Không tải được sự kiện. Hãy bấm Tải lại để thử lại.",
    },
    en: {
        locale: "en-GB", switchTo: "Switch to Vietnamese", refresh: "Refresh",
        heading: "Student events", all: "All events", filterLabel: "Filter events",
        eventListLabel: "Event list", open: "Registration open",
        soon: "Registration opens soon", unknown: "Registration dates unknown", closed: "Registration closed",
        eventDate: "Event date:", opens: "Registration opens:", deadline: "Registration deadline:",
        form: "Open registration form", portal: "Registration on Youth HCMUTE",
        details: "View event", rules: "View rules", announcement: "View announcement",
        noOpen: "No events are currently open for registration.",
        lastLoaded: "Last loaded at", dataGenerated: "Data generated at", requestedAt: "Refresh requested at", refreshFailed: "Refresh failed.",
        failureReasons: { timeout: "The server did not respond within 30 seconds.", network: "Could not connect to the API.", server: "The API returned an error.", payload: "The API returned an unexpected response." }, unchanged: "Checked. The event list has not changed.", stale: "Showing saved data.",
        staleEmpty: "The saved list has no upcoming events.",
        updating: "Refreshing…", checking: "Checking for new events…",
        empty: "No events to display.", loading: "Loading events…",
        slow: "The server is responding slowly. Still waiting…",
        previous: "Last loaded:", error: "Could not load events. Select Refresh to try again.",
    },
};

let language = "vi";
try {
    if (localStorage.getItem(languageKey) === "en") language = "en";
} catch {
    // Use Vietnamese if browser storage is unavailable.
}

let dateFormat;
let dateTimeFormat;

function applyLanguage() {
    const copy = messages[language];
    document.documentElement.lang = language;
    for (const element of document.querySelectorAll("[data-message]")) {
        element.textContent = copy[element.dataset.message];
    }
    languageButton.textContent = language === "vi" ? "EN" : "VI";
    languageButton.setAttribute("aria-label", copy.switchTo);
    filters.setAttribute("aria-label", copy.filterLabel);
    eventList.setAttribute("aria-label", copy.eventListLabel);
    const timeZone = "Asia/Ho_Chi_Minh";
    dateFormat = new Intl.DateTimeFormat(copy.locale, { dateStyle: "medium", timeZone });
    dateTimeFormat = new Intl.DateTimeFormat(copy.locale, { dateStyle: "short", timeStyle: "medium", timeZone });
}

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
        appendText(item, "p", label + " " + dateFormat.format(date) + suffix);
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
    const copy = messages[language];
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
    addDate(body, copy.eventDate, event.event_starts_at, event.event_time_text);
    if (status === "soon") addDate(body, copy.opens, event.registration_starts_at);
    addDate(body, copy.deadline, event.registration_ends_at, event.registration_time_text);

    const links = document.createElement("div");
    links.className = "event-links";
    if (status === "open" || status === "unknown") {
        const buttonClass = status === "open" ? "registration-link" : "";
        addLink(links, copy.form, event.registration_url, buttonClass);
        if (!event.registration_url) {
            addLink(links, copy.portal, event.source_event_url, buttonClass);
        }
    } else {
        addLink(links, copy.details, event.source_event_url);
    }
    addLink(links, copy.rules, event.rules_url);
    addLink(links, copy.announcement, event.announcement_url);
    if (links.childElementCount) body.append(links);

    item.append(body);
    return item;
}

function renderEvents(events, now) {
    const grouped = {open: [], soon: [], unknown: [], closed: []};
    for (const event of events) {
        grouped[registrationStatus(event, now)].push(event);
    }

    for (const status of Object.keys(grouped)) {
        if (activeFilter === "open" && status !== "open") continue;
        if (!grouped[status].length && status !== "open") continue;
        const section = document.createElement("section");
        section.className = "event-group group-" + status;
        const heading = document.createElement("h2");
        heading.className = "group-heading";
        heading.textContent = messages[language][status];
        section.append(heading);
        if (grouped[status].length) {
            const list = document.createElement("ul");
            list.append(...grouped[status].map(event => eventCard(event, status)));
            section.append(list);
        } else {
            const message = document.createElement("p");
            message.className = "group-empty";
            message.textContent = messages[language].noOpen;
            section.append(message);
        }
        eventList.append(section);
    }
}

function isSnapshot(snapshot) {
    return snapshot && isEventList(snapshot.events) && Number.isFinite(snapshot.fetchedAt)
        && snapshot.fetchedAt > 0 && snapshot.fetchedAt <= Date.now();
}

function readSnapshot() {
    try {
        const snapshot = JSON.parse(localStorage.getItem(snapshotKey));
        if (isSnapshot(snapshot)) return snapshot;
    } catch {
        // An unavailable or invalid cache does not block the API request.
    }
    return null;
}

let savedSnapshot = readSnapshot();
let requestState = "loading";
let refreshRequestedAt = null;
let refreshFailure = null;

for (const button of filterButtons) {
    button.addEventListener("click", () => {
        activeFilter = button.dataset.filter;
        for (const option of filterButtons) {
            option.setAttribute("aria-pressed", String(option === button));
        }
        renderCurrentView();
    });
}

function renderCurrentView() {
    const copy = messages[language];
    const requestTime = refreshRequestedAt === null
        ? ""
        : copy.requestedAt + " " + dateTimeFormat.format(refreshRequestedAt) + ". ";
    const failure = copy.failureReasons[refreshFailure];
    if (!savedSnapshot) {
        freshnessLine.hidden = !requestTime;
        freshnessLine.textContent = requestTime.trim();
        statusLine.hidden = false;
        statusLine.textContent = requestState === "error" && failure ? failure : copy[requestState];
        return;
    }

    const now = Date.now();
    const events = savedSnapshot.events.filter(event => event.source === "youth_hcmute" && eventCutoff(event) > now);
    eventList.replaceChildren();
    filters.hidden = !events.length;
    eventList.hidden = !events.length;
    statusLine.hidden = Boolean(events.length);
    freshnessLine.hidden = false;
    freshnessLine.classList.toggle("is-stale", requestState === "stale");
    const timestamp = dateTimeFormat.format(savedSnapshot.fetchedAt);
    const generated = Number.isFinite(savedSnapshot.generatedAt)
        ? ". " + copy.dataGenerated + " " + dateTimeFormat.format(savedSnapshot.generatedAt)
        : "";
    const updated = copy.lastLoaded + " " + timestamp + generated;
    if (requestState === "stale") {
        freshnessLine.textContent = (requestTime ? (failure || copy.refreshFailed) + " " + requestTime : "") + copy.stale + " " + updated;
        statusLine.textContent = copy.staleEmpty;
    } else if (requestState === "loading" || requestState === "slow") {
        freshnessLine.textContent = requestState === "slow"
            ? requestTime + copy.slow + " " + copy.previous + " " + timestamp
            : requestTime + copy.updating + " " + updated;
        statusLine.textContent = copy.checking;
    } else {
        freshnessLine.textContent = requestTime + (requestState === "unchanged" ? copy.unchanged + " " : "") + updated;
        statusLine.textContent = copy.empty;
    }

    if (events.length) {
        renderEvents(events, now);
        const displayed = activeFilter === "open"
            ? events.filter(event => registrationStatus(event, now) === "open")
            : events;
        const ids = displayed.map(eventIdentity).filter(Boolean);
        if (ids.length) chrome.runtime.sendMessage({ type: "events-displayed", ids }).catch(() => {});
    }
}

languageButton.addEventListener("click", () => {
    language = language === "vi" ? "en" : "vi";
    try {
        localStorage.setItem(languageKey, language);
    } catch {
        // The current popup can still switch languages.
    }
    applyLanguage();
    renderCurrentView();
});

async function loadEvents(force = false) {
    if (refreshButton.disabled) return;
    if (force) refreshRequestedAt = Date.now();
    refreshButton.disabled = true;
    refreshFailure = null;
    requestState = "loading";
    renderCurrentView();

    const startupNotice = setTimeout(() => {
        requestState = "slow";
        renderCurrentView();
    }, 8000);

    try {
        const signal = AbortSignal.timeout(30000);
        let result = await new Promise((resolve, reject) => {
            function cancel() { reject(signal.reason); }
            signal.addEventListener("abort", cancel, { once: true });
            chrome.runtime.sendMessage({ type: "refresh-events", force }).then(resolve, () => resolve(null))
                .finally(() => signal.removeEventListener("abort", cancel));
        });
        if (result?.error) {
            refreshFailure = result.error;
            throw new Error(result.error);
        }
        if (!isSnapshot(result?.snapshot)) {
            result = { snapshot: await fetchEventSnapshot(signal) };
        }
        const unchanged = force && savedSnapshot
            && JSON.stringify(savedSnapshot.events) === JSON.stringify(result.snapshot.events);
        savedSnapshot = result.snapshot;
        requestState = unchanged ? "unchanged" : "fresh";
        renderCurrentView();
        try {
            localStorage.setItem(snapshotKey, JSON.stringify(savedSnapshot));
        } catch {
            // The current popup can still use the latest response.
        }
    } catch (error) {
        refreshFailure ||= refreshError(error);
        requestState = savedSnapshot ? "stale" : "error";
        renderCurrentView();
    } finally {
        clearTimeout(startupNotice);
        refreshButton.disabled = false;
    }
}

applyLanguage();
refreshButton.addEventListener("click", () => loadEvents(true));
renderCurrentView();
chrome.storage.local.get(snapshotKey).then(stored => {
    const snapshot = stored[snapshotKey];
    if (isSnapshot(snapshot) && (!savedSnapshot || snapshot.fetchedAt > savedSnapshot.fetchedAt)) {
        savedSnapshot = snapshot;
        renderCurrentView();
    }
}).catch(() => {}).finally(() => {
    if (refreshButton.disabled) return;
    if (savedSnapshot && Date.now() - savedSnapshot.fetchedAt < 60000) {
        requestState = "fresh";
        renderCurrentView();
    } else {
        loadEvents();
    }
});
