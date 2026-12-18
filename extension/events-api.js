import { fetchYouthEvents } from "./youth-events.js";

export const snapshotKey = "utelity.events.snapshot.v1";
export const refreshIntervalMs = 5 * 60 * 1000;

export async function fetchEventSnapshot(signal) {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(7000)]);
    let events;
    try {
        events = await fetchYouthEvents(Date.now(), requestSignal);
    } catch (error) {
        requestSignal.throwIfAborted();
        let kind = "payload";
        if (error instanceof TypeError) kind = "network";
        else if (error.message.startsWith("Youth HCMUTE returned HTTP")) kind = "server";
        throw new Error(kind, { cause: error });
    }
    return { events, fetchedAt: Date.now() };
}

export function isEventList(events) {
    return Array.isArray(events) && events.every(event => event && typeof event.title === "string" && event.title.trim());
}

export function eventCutoff(event) {
    return event.source === "youth_hcmute" ? Date.parse(event.event_starts_at) : NaN;
}

export function isSnapshot(snapshot, now = Date.now()) {
    return isEventList(snapshot?.events) && Number.isFinite(snapshot.fetchedAt)
        && snapshot.fetchedAt > 0 && snapshot.fetchedAt <= now;
}

export function isFreshSnapshot(snapshot, now = Date.now()) {
    return isSnapshot(snapshot, now) && now - snapshot.fetchedAt < refreshIntervalMs;
}

export function registrationStatus(event, now) {
    const starts = Date.parse(event.registration_starts_at);
    const ends = Date.parse(event.registration_ends_at);
    const hasStart = Number.isFinite(starts);
    const hasEnd = Number.isFinite(ends);
    if (hasStart && hasEnd && ends < starts) return "unknown";
    if (hasEnd && ends <= now) return "closed";
    if (hasStart && starts > now) return "soon";
    if (hasEnd && (hasStart || event.registration_url)) return "open";
    return "unknown";
}

export function eventIdentity(event) {
    return event.source && event.source_event_id ? JSON.stringify([event.source, event.source_event_id]) : null;
}

export function refreshError(error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") return "timeout";
    return ["network", "payload", "server"].includes(error?.message) ? error.message : "error";
}
