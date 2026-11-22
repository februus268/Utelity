const eventsUrl = "https://utelity.onrender.com/events";
const feedUrl = "https://utelity-event-feed-dev.congquyennv123.workers.dev/events";

export async function fetchEventSnapshot(signal) {
    try {
        const feedSignal = AbortSignal.any([signal, AbortSignal.timeout(7000)]);
        const response = await fetch(feedUrl, { signal: feedSignal, cache: "no-store" });
        if (response.ok) {
            const feed = await response.json();
            const generatedAt = Date.parse(feed?.generated_at);
            const fetchedAt = Date.now();
            const serverTime = Date.parse(response.headers.get("date"));
            const feedAge = (Number.isFinite(serverTime) ? serverTime : fetchedAt) - generatedAt;
            if (isEventList(feed?.events) && Number.isFinite(feedAge)
                && feedAge >= -60_000 && feedAge <= 60 * 60 * 1000) {
                const events = youthEvents(feed.events);
                if (events.length || !feed.events.length) return { events, generatedAt, fetchedAt };
            }
        }
    } catch {
        signal.throwIfAborted();
    }
    signal.throwIfAborted();
    const events = youthEvents(await fetchRenderEvents(signal));
    return { events, fetchedAt: Date.now() };
}

async function fetchRenderEvents(signal) {
    while (true) {
        const response = await fetch(eventsUrl, { signal, cache: "no-store" }).catch(error => {
            if (signal.aborted) throw signal.reason;
            throw new Error("network", { cause: error });
        });
        const contentType = response.headers.get("content-type") || "";
        if (response.ok && contentType.includes("application/json")) {
            const events = await response.json();
            if (!isEventList(events)) throw new Error("payload");
            return events;
        }
        const wakingUp = contentType.includes("text/html") && response.ok;
        const gatewayUnavailable = [502, 503, 504].includes(response.status)
            && !contentType.includes("application/json");
        if (!wakingUp && !gatewayUnavailable) throw new Error(response.ok ? "payload" : "server");
        signal.throwIfAborted();
        await new Promise((resolve, reject) => {
            const retry = setTimeout(() => {
                signal.removeEventListener("abort", cancelRetry);
                resolve();
            }, 3000);

            function cancelRetry() {
                clearTimeout(retry);
                reject(signal.reason);
            }

            signal.addEventListener("abort", cancelRetry, { once: true });
        });
    }
}

function youthEvents(events) {
    return events.filter(event => event.source === "youth_hcmute");
}

export function isEventList(events) {
    return Array.isArray(events) && events.every(event => event && typeof event.title === "string");
}

export function eventCutoff(event) {
    return Date.parse(event.event_starts_at);
}

export function eventIdentity(event) {
    return event.source && event.source_event_id
        ? JSON.stringify([event.source, event.source_event_id])
        : null;
}

export function refreshError(error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") return "timeout";
    return ["network", "payload", "server"].includes(error?.message) ? error.message : "error";
}
