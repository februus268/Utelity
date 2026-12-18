import { eventCutoff, eventIdentity, fetchEventSnapshot, isEventList, isFreshSnapshot, refreshError, refreshIntervalMs, snapshotKey } from "./events-api.js";

const seenKey = "utelity.events.seen.v1";
const alarmName = "utelity-check-events";
const alarmPeriod = refreshIntervalMs / 60000;
const retentionMs = 30 * 24 * 60 * 60 * 1000;

let pendingRefresh;
let pendingStorage = Promise.resolve();

// Keep reads and writes in order when the popup and the alarm run together.
function updateBadge({ snapshot, displayed = [] } = {}) {
    const update = pendingStorage.then(async () => {
        const stored = await chrome.storage.local.get([snapshotKey, seenKey]);
        const current = snapshot ?? stored[snapshotKey];
        if (!isEventList(current?.events)) return true;

        const now = Date.now();
        const upcoming = current.events
            .filter(event => eventIdentity(event) && eventCutoff(event) > now);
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
        await chrome.action.setBadgeTextColor?.({ color: "#ffffff" }).catch(error => {
            console.warn("[Utelity] Failed to set badge text color", error);
        });
        const count = unread.size;
        await chrome.action.setBadgeText({ text: count ? (count > 99 ? "99+" : String(count)) : "" });
        return true;
    }).catch(error => {
        console.warn("[Utelity] Failed to update event cache or badge", error);
        return false;
    });
    pendingStorage = update;
    return update;
}

async function refreshSnapshot(force) {
    const stored = await chrome.storage.local.get(snapshotKey).catch(error => {
        console.warn("[Utelity] Failed to read event cache", error);
        return {};
    });
    const cached = stored[snapshotKey];
    if (!force && isFreshSnapshot(cached)) return cached;
    if (!pendingRefresh) {
        pendingRefresh = (async () => {
            const snapshot = await fetchEventSnapshot(AbortSignal.timeout(10000));
            await updateBadge({ snapshot });
            return snapshot;
        })().catch(error => {
            console.warn("[Utelity] Failed to refresh events:", refreshError(error));
            throw error;
        }).finally(() => { pendingRefresh = undefined; });
    }
    return pendingRefresh;
}

async function checkForEvents() {
    try {
        await refreshSnapshot(true);
    } catch {
        await updateBadge();
    }
}

async function initializeBadge() {
    const alarm = await chrome.alarms.get(alarmName);
    if (alarm?.periodInMinutes !== alarmPeriod) {
        await chrome.alarms.create(alarmName, { periodInMinutes: alarmPeriod });
    }
    await updateBadge();
    await checkForEvents();
}

function onStartup() {
    initializeBadge().catch(error => console.warn("[Utelity] Failed to initialize event checks", error));
}

chrome.runtime.onInstalled.addListener(onStartup);
chrome.runtime.onStartup.addListener(onStartup);
chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === alarmName) checkForEvents();
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === "events-displayed" && Array.isArray(message.ids)) {
        updateBadge({ displayed: message.ids }).then(reply);
        return true;
    }
    if (message?.type !== "refresh-events") return;
    refreshSnapshot(message.force === true)
        .then(snapshot => reply({ snapshot }), error => reply({ error: refreshError(error) }));
    return true;
});
