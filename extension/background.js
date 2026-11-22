import { eventCutoff, eventIdentity, fetchEventSnapshot, isEventList, refreshError } from "./events-api.js";

const snapshotKey = "utelity.events.snapshot.v1";
const seenKey = "utelity.events.seen.v1";
const alarmName = "utelity-check-events";
const alarmPeriod = 1;
const retentionMs = 30 * 24 * 60 * 60 * 1000;

let pendingRefresh;
let pendingStorage = Promise.resolve();

// Keep reads and writes in order when the popup and the alarm run together.
function updateBadge({ snapshot, displayed = [] } = {}) {
    const update = pendingStorage.then(async () => {
        const stored = await chrome.storage.local.get([snapshotKey, seenKey]);
        const current = snapshot ?? stored[snapshotKey];
        if (!isEventList(current?.events)) return;

        const now = Date.now();
        const upcoming = current.events
            .filter(event => event.source === "youth_hcmute" && eventIdentity(event) && eventCutoff(event) > now);
        const baseline = isEventList(stored[snapshotKey]?.events) ? stored[snapshotKey] : current;
        const previous = stored[seenKey] ?? Object.fromEntries(
            baseline.events.filter(event => eventIdentity(event) && eventCutoff(event) > now)
                .map(event => [eventIdentity(event), eventCutoff(event) + retentionMs])
        );
        const seen = Object.fromEntries(Object.entries(previous).filter(([, expires]) => expires > now));
        const displayedIds = new Set(displayed);
        const unread = new Set();
        for (const event of upcoming) {
            const id = eventIdentity(event);
            if (Object.hasOwn(seen, id) || displayedIds.has(id)) {
                seen[id] = eventCutoff(event) + retentionMs;
            } else {
                unread.add(id);
            }
        }

        await chrome.storage.local.set({ [seenKey]: seen, ...(snapshot && { [snapshotKey]: snapshot }) });
        await chrome.action.setBadgeBackgroundColor({ color: "#b91c1c" });
        await chrome.action.setBadgeTextColor?.({ color: "#ffffff" }).catch(() => {});
        const count = unread.size;
        await chrome.action.setBadgeText({ text: count ? (count > 99 ? "99+" : String(count)) : "" });
    });
    pendingStorage = update.catch(() => {});
    return update;
}

async function refreshSnapshot(force) {
    const stored = await chrome.storage.local.get(snapshotKey).catch(() => ({}));
    const cached = stored[snapshotKey];
    if (!force && cached && isEventList(cached.events) && Date.now() - cached.fetchedAt < 60000) return cached;
    if (!pendingRefresh) {
        pendingRefresh = (async () => {
            const snapshot = await fetchEventSnapshot(AbortSignal.timeout(29000));
            await updateBadge({ snapshot }).catch(() => {});
            return snapshot;
        })().finally(() => { pendingRefresh = undefined; });
    }
    return pendingRefresh;
}

async function checkForEvents() {
    try {
        await refreshSnapshot(true);
    } catch {
        await updateBadge().catch(() => {});
    }
}

async function initializeBadge() {
    const alarm = await chrome.alarms.get(alarmName);
    if (alarm?.periodInMinutes !== alarmPeriod) {
        await chrome.alarms.create(alarmName, { periodInMinutes: alarmPeriod });
    }
    await updateBadge().catch(() => {});
    await checkForEvents();
}

chrome.runtime.onInstalled.addListener(() => { initializeBadge().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { initializeBadge().catch(() => {}); });
chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === alarmName) checkForEvents();
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === "events-displayed" && Array.isArray(message.ids)) {
        updateBadge({ displayed: message.ids }).then(() => reply(true), () => reply(false));
        return true;
    }
    if (message?.type !== "refresh-events") return;
    refreshSnapshot(message.force === true)
        .then(snapshot => reply({ snapshot }), error => reply({ error: refreshError(error) }));
    return true;
});
