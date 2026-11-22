const eventsUrl = "https://utelity.onrender.com/events";
const feedUrl = "https://utelity-event-feed-dev.congquyennv123.workers.dev/events";

export async function fetchEventSnapshot(signal) {
    try {
        const feedSignal = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
        const response = await fetch(feedUrl, { signal: feedSignal, cache: "no-store" });
        if (response.ok) {
            const feed = await response.json();
            const generatedAt = Date.parse(feed?.generated_at);
            const fetchedAt = Date.now();
            if (isEventList(feed?.events) && generatedAt <= fetchedAt
                && fetchedAt - generatedAt <= 60 * 60 * 1000) {
                return { events: feed.events, generatedAt, fetchedAt };
            }
        }
    } catch {
        signal.throwIfAborted();
    }
    signal.throwIfAborted();
    const events = await fetchRenderEvents(signal);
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

export function isEventList(events) {
    return Array.isArray(events) && events.every(event => event && typeof event.title === "string");
}

export function eventCutoff(event) {
    return Date.parse(event.source === "facebook" ? event.expires_at : event.event_starts_at);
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
