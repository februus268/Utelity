import { eventCutoff, eventIdentity, fetchEventSnapshot, isFreshSnapshot, isSnapshot, refreshError, registrationStatus, snapshotKey } from "./events-api.js";
import { createEventTranslator } from "./event-translation.js";

const refreshButton = document.querySelector("#refresh");
const eventList = document.querySelector("#events");
const filters = document.querySelector("#filters");
const filterButtons = filters.querySelectorAll("button");
let activeFilter = "all";
const statusLine = document.querySelector("#status");
const freshnessLine = document.querySelector("#freshness");
const languageButton = document.querySelector("#language");
const translationTools = document.querySelector("#translation-tools");
const translationStatus = document.querySelector("#translation-status");
const translateButton = document.querySelector("#translate");
const languageKey = "utelity.language";
const eventTranslator = createEventTranslator({ storage: {
    getItem: key => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
} });
const translationTargets = new Map();
let translationTask;
let translationState;
const messages = {
    vi: {
        locale: "vi-VN", switchTo: "Chuyển sang tiếng Anh", refresh: "Tải lại",
        heading: "Sự kiện HCM-UTE", all: "Tất cả", filterOpen: "Mở đăng ký", filterLabel: "Lọc sự kiện",
        eventListLabel: "Danh sách sự kiện", open: "Đang mở đăng ký",
        soon: "Sắp mở đăng ký", unknown: "Chưa rõ hạn đăng ký", closed: "Đã đóng đăng ký",
        eventDate: "Ngày diễn ra:", opens: "Mở đăng ký:", deadline: "Hạn đăng ký:",
        form: "Mở form đăng ký", portal: "Xem đăng ký trên Youth HCMUTE",
        details: "Xem sự kiện", rules: "Xem thể lệ", announcement: "Xem thông báo",
        noOpen: "Hiện chưa có sự kiện nào đang mở đăng ký.",
        lastLoaded: "Cập nhật lúc", stale: "Đang xem bản lưu.",
        failureReasons: { timeout: "Kết nối quá thời gian chờ.", network: "Không kết nối được tới API.", server: "Nguồn sự kiện tạm thời không khả dụng.", payload: "API trả dữ liệu không đúng định dạng." },
        staleEmpty: "Bản lưu không có sự kiện sắp diễn ra.",
        updating: "Đang cập nhật…", checking: "Đang kiểm tra sự kiện mới…",
        empty: "Chưa có sự kiện để hiển thị.", loading: "Đang tải sự kiện…",
        error: "Hãy bấm Tải lại để thử lại.",
    },
    en: {
        locale: "en-GB", switchTo: "Switch to Vietnamese", refresh: "Refresh",
        heading: "HCM-UTE events", all: "All events", filterOpen: "Open registration", filterLabel: "Filter events",
        eventListLabel: "Event list", open: "Registration open",
        soon: "Registration opens soon", unknown: "Registration dates unknown", closed: "Registration closed",
        eventDate: "Event date:", opens: "Registration opens:", deadline: "Registration deadline:",
        form: "Open registration form", portal: "Registration on Youth HCMUTE",
        details: "View event", rules: "View rules", announcement: "View announcement",
        noOpen: "No events are currently open for registration.",
        lastLoaded: "Updated at", stale: "Showing the saved list.",
        failureReasons: { timeout: "The connection timed out.", network: "Could not connect to the API.", server: "The event feed is temporarily unavailable.", payload: "The API returned an unexpected response." },
        staleEmpty: "The saved list has no upcoming events.",
        updating: "Refreshing…", checking: "Checking for new events…",
        empty: "No events to display.", loading: "Loading events…",
        error: "Select Refresh to try again.",
    },
};

let language = "vi";
try {
    if (localStorage.getItem(languageKey) === "en") language = "en";
} catch (error) {
    console.warn("[Utelity] Failed to read language preference", error);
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
    dateTimeFormat = new Intl.DateTimeFormat(copy.locale, { dateStyle: "short", timeStyle: "short", timeZone });
}

function appendEventText(parent, tag, source, className = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    source = String(source);
    const translated = language === "en" ? eventTranslator.lookup(source) : undefined;
    element.textContent = translated ?? source;
    element.lang = translated === undefined ? "vi" : "en";
    if (translated !== undefined && translated !== source) element.title = source;
    if (language === "en" && translated === undefined) {
        if (!translationTargets.has(source)) translationTargets.set(source, []);
        translationTargets.get(source).push(element);
    }
    parent.append(element);
}

function showTranslationStatus(state, progress) {
    translationState = state;
    const messages = {
        checking: "Checking on-device translation…",
        downloading: Number.isFinite(progress) ? `Downloading translation model… ${progress}%` : "Preparing translation model…",
        translating: "Translating events on your device…",
        needsDownload: "Download the translation model to translate events.",
        unsupported: "On-device translation is unavailable. Showing original text.",
        failed: "Some events could not be translated. Showing original text.",
    };
    const message = messages[state];
    translationTools.hidden = language !== "en" || !translationTargets.size || !message;
    if (translationTools.hidden) return;
    translationStatus.textContent = message;
    translateButton.hidden = state !== "needsDownload" && state !== "failed";
    translateButton.textContent = state === "needsDownload" ? "Enable" : "Retry";
}

function applyEventTranslation(source, translated) {
    for (const element of translationTargets.get(source) ?? []) {
        element.textContent = translated;
        element.lang = "en";
        if (translated !== source) element.title = source;
    }
    translationTargets.delete(source);
}

async function runTranslation(task) {
    const state = await eventTranslator.translate(() => translationTargets.keys(), {
        signal: task.controller.signal,
        onStatus(state, progress) {
            if (translationTask === task) showTranslationStatus(state, progress);
        },
        onTranslation(source, translated) {
            if (translationTask === task) applyEventTranslation(source, translated);
        },
    });
    if (translationTask !== task) return;
    translationTask = undefined;
    showTranslationStatus(state);
    if (state === "complete" && translationTargets.size) startTranslation();
}

function startTranslation(retry = false) {
    if (language !== "en" || !translationTargets.size) {
        translationTools.hidden = true;
        return;
    }
    if (translationTask) {
        translationTools.hidden = false;
        return;
    }
    if (!retry && ["needsDownload", "unsupported", "failed"].includes(translationState)) {
        showTranslationStatus(translationState);
        return;
    }
    const task = { controller: new AbortController() };
    translationTask = task;
    showTranslationStatus("checking");
    runTranslation(task).catch(error => {
        if (translationTask !== task) return;
        console.warn("[Utelity] Translation stopped", error.name);
        translationTask = undefined;
        showTranslationStatus("failed");
    });
}

function stopTranslation() {
    const task = translationTask;
    translationTask = undefined;
    task?.controller.abort();
    translationState = undefined;
    translationTargets.clear();
    translationTools.hidden = true;
    eventTranslator.flush();
}

function addDate(item, label, value, sourceTime = "", emphasized = false) {
    if (!value) return;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
        const time = language === "en" && typeof sourceTime === "string"
            ? sourceTime.replace(/\b(\d{1,2})[gh](\d{2})?\b/gi, (_, hour, minute) => `${hour.padStart(2, "0")}:${minute ?? "00"}`)
                .replace(/\s*(?:đến|tới)\s*/gi, " – ")
            : sourceTime;
        const suffix = time ? " · " + time : "";
        const row = document.createElement("p");
        row.className = emphasized ? "event-date is-deadline" : "event-date";
        const caption = document.createElement("span");
        caption.className = "date-label";
        caption.textContent = label;
        const formatted = document.createElement("span");
        formatted.className = "date-value";
        formatted.textContent = dateFormat.format(date) + suffix;
        const details = document.createElement("span");
        details.append(caption, " ", formatted);
        row.append(details);
        item.append(row);
    }
}

function addLink(parent, label, value, className = "") {
    if (!value) return false;
    const url = URL.parse(value);
    if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) return false;
    const link = document.createElement("a");
    link.className = className;
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = label;
    parent.append(link);
    return true;
}

function eventCard(event, status) {
    const copy = messages[language];
    const item = document.createElement("li");
    item.className = "event";
    const body = document.createElement("div");
    body.className = "event-body";
    appendEventText(body, "h3", event.title);
    if (event.participation_benefits) {
        appendEventText(body, "p", event.participation_benefits, "benefits");
    }
    addDate(body, copy.eventDate, event.event_starts_at, event.event_time_text);
    if (status === "soon") addDate(body, copy.opens, event.registration_starts_at);
    addDate(body, copy.deadline, event.registration_ends_at, event.registration_time_text, true);

    const links = document.createElement("div");
    links.className = "event-links";
    if (status === "open" || status === "unknown") {
        const buttonClass = status === "open" ? "registration-link" : "";
        const hasForm = addLink(links, copy.form, event.registration_url, buttonClass);
        if (!hasForm) {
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

let renderedView;

function sameEvent(a, b) {
    if (a === b) return true;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && a[key] === b[key]);
}

function renderEvents(grouped) {
    const statuses = activeFilter === "open" ? ["open"] : Object.keys(grouped);
    const unchanged = renderedView?.language === language && renderedView.filter === activeFilter
        && statuses.every(status => grouped[status].length === renderedView.grouped[status].length
            && grouped[status].every((event, index) => sameEvent(event, renderedView.grouped[status][index])));
    if (unchanged) {
        renderedView.grouped = grouped;
        return;
    }

    renderedView = undefined;
    translationTargets.clear();
    eventList.replaceChildren();
    for (const status of statuses) {
        if (!grouped[status].length && activeFilter !== "open") continue;
        const section = document.createElement("section");
        section.className = "event-group group-" + status;
        const heading = document.createElement("h2");
        heading.className = "group-heading";
        heading.textContent = messages[language][status];
        heading.dataset.count = String(grouped[status].length);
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
    renderedView = { language, filter: activeFilter, grouped };
}

function readSnapshot() {
    try {
        const snapshot = JSON.parse(localStorage.getItem(snapshotKey));
        if (isSnapshot(snapshot)) return snapshot;
    } catch (error) {
        console.warn("[Utelity] Failed to read popup cache", error);
    }
    return null;
}

let savedSnapshot = readSnapshot();
let requestState = "loading";
let refreshFailure = null;
let acknowledgments;

async function acknowledgeDisplayed(events) {
    // A fresh snapshot may have been stored by the worker since the previous view.
    if (acknowledgments?.snapshot !== savedSnapshot) {
        acknowledgments = { snapshot: savedSnapshot, sent: new Set(), pending: new Set() };
    }
    const { sent, pending } = acknowledgments;
    const ids = [...new Set(events.map(eventIdentity).filter(id => id && !sent.has(id) && !pending.has(id)))];
    if (!ids.length) return;

    for (const id of ids) pending.add(id);
    try {
        const success = await chrome.runtime.sendMessage({ type: "events-displayed", ids });
        if (success === true) {
            for (const id of ids) sent.add(id);
        }
    } catch (error) {
        console.warn("[Utelity] Failed to acknowledge displayed events", error);
    } finally {
        for (const id of ids) pending.delete(id);
    }
}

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
    const failure = copy.failureReasons[refreshFailure];
    statusLine.dataset.state = requestState;
    if (!savedSnapshot) {
        translationTools.hidden = true;
        freshnessLine.hidden = true;
        statusLine.hidden = false;
        statusLine.textContent = requestState === "error" && failure ? failure + " " + copy.error : copy[requestState];
        return;
    }

    const now = Date.now();
    const events = savedSnapshot.events.filter(event => eventCutoff(event) > now);
    filters.hidden = !events.length;
    eventList.hidden = !events.length;
    statusLine.hidden = Boolean(events.length);
    freshnessLine.hidden = false;
    freshnessLine.classList.toggle("is-stale", requestState === "stale");
    freshnessLine.classList.toggle("is-loading", requestState === "loading");
    const updated = copy.lastLoaded + " " + dateTimeFormat.format(savedSnapshot.fetchedAt);
    if (requestState === "stale") {
        freshnessLine.textContent = copy.stale + " " + updated;
        statusLine.textContent = copy.staleEmpty;
    } else if (requestState === "loading") {
        freshnessLine.textContent = copy.updating;
        statusLine.textContent = copy.checking;
    } else {
        freshnessLine.textContent = updated;
        statusLine.textContent = copy.empty;
    }

    if (events.length) {
        const grouped = { open: [], soon: [], unknown: [], closed: [] };
        for (const event of events) {
            grouped[registrationStatus(event, now)].push(event);
        }
        for (const button of filterButtons) {
            button.dataset.count = String(button.dataset.filter === "open" ? grouped.open.length : events.length);
        }
        renderEvents(grouped);
        acknowledgeDisplayed(activeFilter === "open" ? grouped.open : events);
    } else if (renderedView) {
        eventList.replaceChildren();
        renderedView = undefined;
        translationTargets.clear();
    }
    startTranslation();
}

languageButton.addEventListener("click", () => {
    stopTranslation();
    language = language === "vi" ? "en" : "vi";
    try {
        localStorage.setItem(languageKey, language);
    } catch (error) {
        console.warn("[Utelity] Failed to save language preference", error);
    }
    applyLanguage();
    renderCurrentView();
});
translateButton.addEventListener("click", () => startTranslation(true));
globalThis.addEventListener?.("pagehide", stopTranslation);

async function loadEvents(force = false) {
    if (refreshButton.disabled) return;
    refreshButton.disabled = true;
    refreshFailure = null;
    requestState = "loading";
    renderCurrentView();

    try {
        const signal = AbortSignal.timeout(12000);
        let result = await new Promise((resolve, reject) => {
            function cancel() { reject(signal.reason); }
            signal.addEventListener("abort", cancel, { once: true });
            chrome.runtime.sendMessage({ type: "refresh-events", force }).then(resolve, error => {
                console.warn("[Utelity] Background refresh unavailable; using direct API request", error);
                resolve(null);
            })
                .finally(() => signal.removeEventListener("abort", cancel));
        });
        if (result?.error) {
            refreshFailure = result.error;
            throw new Error(result.error);
        }
        if (!isSnapshot(result?.snapshot)) {
            result = { snapshot: await fetchEventSnapshot(signal) };
        }
        savedSnapshot = result.snapshot;
        requestState = "fresh";
        renderCurrentView();
        try {
            localStorage.setItem(snapshotKey, JSON.stringify(savedSnapshot));
        } catch (error) {
            console.warn("[Utelity] Failed to save popup cache", error);
        }
    } catch (error) {
        refreshFailure ||= refreshError(error);
        console.warn("[Utelity] Failed to refresh popup events:", refreshFailure);
        requestState = savedSnapshot ? "stale" : "error";
        renderCurrentView();
    } finally {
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
}).catch(error => {
    console.warn("[Utelity] Failed to read shared event cache", error);
}).finally(() => {
    if (refreshButton.disabled) return;
    if (isFreshSnapshot(savedSnapshot)) {
        requestState = "fresh";
        renderCurrentView();
    } else {
        loadEvents();
    }
});
