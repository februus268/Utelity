const eventsUrl = "https://utelity.onrender.com/events";
const refreshButton = document.querySelector("#refresh");
const eventList = document.querySelector("#events");
const statusLine = document.querySelector("#status");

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

async function loadCover(item, value) {
    const url = URL.parse(value);
    if (!url || url.origin !== "https://api.hcmute.edu.vn:8443"
        || !/^\/zuul\/youth-hcmute\/rest\/file\/view\/[a-f0-9]{24}$/i.test(url.pathname)) return;

    try {
        const response = await fetch(url, {
            credentials: "omit",
            redirect: "error",
            signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return;
        const blob = await response.blob();
        const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
        const signature = Array.from(header, byte => byte.toString(16).padStart(2, "0")).join("");
        const imageType = signature.startsWith("ffd8ff") ? "image/jpeg"
            : signature.startsWith("89504e470d0a1a0a") ? "image/png"
            : null;
        if (!imageType || !item.isConnected) return;

        const image = document.createElement("img");
        image.className = "event-cover";
        image.alt = "";
        const imageUrl = URL.createObjectURL(blob.slice(0, blob.size, imageType));
        image.addEventListener("load", () => {
            URL.revokeObjectURL(imageUrl);
            if (item.isConnected) item.prepend(image);
        }, { once: true });
        image.addEventListener("error", () => URL.revokeObjectURL(imageUrl), { once: true });
        image.src = imageUrl;
    } catch {
        // Keep the event readable when the source image is unavailable.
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

function eventCard(event) {
    const item = document.createElement("li");
    item.className = "event";
    appendText(item, "h2", event.title);
    if (event.participation_benefits) {
        appendText(item, "p", event.participation_benefits);
    }
    addDate(item, "Ngày diễn ra", event.event_starts_at, event.event_time_text);
    addDate(item, "Hạn đăng ký", event.registration_ends_at);

    const deadline = Date.parse(event.registration_ends_at);
    const registrationClosed = Number.isFinite(deadline) && deadline <= Date.now();
    if (registrationClosed) {
        appendText(item, "p", "Đã hết hạn đăng ký theo nguồn.");
    }

    const links = document.createElement("div");
    links.className = "event-links";
    if (!registrationClosed) {
        addLink(links, "Mở form đăng ký", event.registration_url, "registration-link");
        if (!event.registration_url) {
            addLink(links, "Xem đăng ký trên Youth HCMUTE", event.source_event_url);
        }
    }
    addLink(links, "Xem thể lệ", event.rules_url);
    addLink(links, "Xem thông báo", event.announcement_url);
    if (links.childElementCount) item.append(links);

    if (event.cover_image_url) loadCover(item, event.cover_image_url);
    return item;
}

async function loadEvents() {
    refreshButton.disabled = true;
    eventList.hidden = true;
    eventList.replaceChildren();
    statusLine.hidden = false;
    statusLine.textContent = "Đang tải sự kiện…";

    try {
        const response = await fetch(eventsUrl, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error("Events request failed");
        const events = await response.json();
        if (!Array.isArray(events)) throw new Error("Expected an event list");

        if (events.length === 0) {
            statusLine.textContent = "Chưa có sự kiện để hiển thị.";
            return;
        }

        eventList.append(...events.map(eventCard));
        eventList.hidden = false;
        statusLine.hidden = true;
    } catch {
        statusLine.textContent = "Không tải được sự kiện. Kiểm tra API Utelity rồi bấm Tải lại.";
    } finally {
        refreshButton.disabled = false;
    }
}

refreshButton.addEventListener("click", loadEvents);
loadEvents();
