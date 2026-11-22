import { fetchEventSnapshot, isEventList, refreshError } from "./events-api.js";

const snapshotKey = "utelity.events.snapshot.v1";

let pendingRefresh;

async function refreshSnapshot(force) {
    const stored = await chrome.storage.local.get(snapshotKey).catch(() => ({}));
    const cached = stored[snapshotKey];
    if (!force && cached && isEventList(cached.events) && Date.now() - cached.fetchedAt < 60000) return cached;
    if (!pendingRefresh) {
        pendingRefresh = (async () => {
            const snapshot = await fetchEventSnapshot(AbortSignal.timeout(29000));
            await chrome.storage.local.set({ [snapshotKey]: snapshot }).catch(() => {});
            return snapshot;
        })().finally(() => { pendingRefresh = undefined; });
    }
    return pendingRefresh;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "refresh-events") return;
    refreshSnapshot(message.force === true)
        .then(snapshot => reply({ snapshot }), error => reply({ error: refreshError(error) }));
    return true;
});
