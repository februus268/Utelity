const cacheKey = "utelity.translations.en.v1";
const languagePair = { sourceLanguage: "vi", targetLanguage: "en" };
const maxEntries = 1600;
const maxCharacters = 300000;

const glossary = new Map([
    ["điểm rèn luyện", "Conduct points"],
    ["điểm rèn luyện (drl)", "Conduct points (DRL)"],
    ["điểm rèn luyện (đrl)", "Conduct points (DRL)"],
    ["điểm ctxh", "Community service points"],
    ["điểm công tác xã hội", "Community service points"],
    ["không có điểm rèn luyện", "No conduct points"],
    ["không có điểm ctxh", "No community service points"],
    ["không có điểm công tác xã hội", "No community service points"],
]);

function glossaryTranslation(source) {
    return glossary.get(source.normalize("NFC").trim().toLocaleLowerCase("vi").replace(/\s+/g, " "));
}

// Local to the popup. The browser downloads the vi–en model on demand.
export function createEventTranslator({
    storage,
    getApi = () => globalThis.Translator,
    hasActivation = () => globalThis.navigator?.userActivation?.isActive === true,
}) {
    const cache = new Map();
    let characters = 0;
    let loaded = false;
    let unsaved = 0;

    function remember(source, translated) {
        if (cache.has(source)) characters -= source.length + cache.get(source).length;
        cache.delete(source);
        cache.set(source, translated);
        characters += source.length + translated.length;
        while (cache.size > maxEntries || characters > maxCharacters) {
            const [key, value] = cache.entries().next().value;
            cache.delete(key);
            characters -= key.length + value.length;
        }
    }

    function loadCache() {
        if (loaded) return;
        loaded = true;
        try {
            const entries = JSON.parse(storage.getItem(cacheKey));
            if (!Array.isArray(entries)) return;
            for (const entry of entries) {
                if (Array.isArray(entry) && entry.length === 2
                    && typeof entry[0] === "string" && entry[0].trim()
                    && typeof entry[1] === "string" && entry[1].trim()) {
                    remember(entry[0], entry[1]);
                }
            }
        } catch (error) {
            console.warn("[Utelity] Failed to read translation cache", error);
        }
    }

    function lookup(source) {
        const fixed = glossaryTranslation(source);
        if (fixed) return fixed;
        loadCache();
        return cache.get(source);
    }

    function flush() {
        if (!unsaved) return;
        unsaved = 0;
        try {
            storage.setItem(cacheKey, JSON.stringify([...cache]));
        } catch (error) {
            console.warn("[Utelity] Failed to save translation cache", error);
        }
    }

    async function translate(getSources, { signal, onStatus, onTranslation }) {
        const api = getApi();
        if (!api || typeof api.availability !== "function" || typeof api.create !== "function") return "unsupported";

        let session;
        let failed = false;
        try {
            signal.throwIfAborted();
            const availability = await api.availability(languagePair);
            signal.throwIfAborted();
            if (availability === "unavailable") return "unsupported";
            if (availability !== "available") {
                if (!["downloadable", "downloading"].includes(availability)) return "unsupported";
                if (!hasActivation()) return "needsDownload";
                onStatus("downloading");
            }

            session = await api.create({
                ...languagePair,
                signal,
                monitor(monitor) {
                    monitor.addEventListener("downloadprogress", event => {
                        const progress = Number.isFinite(event.loaded) ? Math.round(Math.min(1, Math.max(0, event.loaded)) * 100) : undefined;
                        if (!signal.aborted) onStatus("downloading", progress);
                    });
                },
            });
            signal.throwIfAborted();
            onStatus("translating");

            // The iterator is live so a refreshed or filtered feed can add or remove texts.
            const attempted = new Set();
            for (const source of getSources()) {
                signal.throwIfAborted();
                if (attempted.has(source)) continue;
                attempted.add(source);
                const existing = lookup(source);
                if (existing !== undefined) {
                    onTranslation(source, existing);
                    continue;
                }
                try {
                    const result = await session.translate(source, { signal });
                    signal.throwIfAborted();
                    if (typeof result !== "string" || !result.trim()) throw new Error("Empty translation");
                    const translated = result.trim();
                    remember(source, translated);
                    if (++unsaved >= 8) flush();
                    onTranslation(source, translated);
                } catch (error) {
                    if (signal.aborted) throw error;
                    if (!failed) console.warn("[Utelity] Event translation failed", error.name);
                    failed = true;
                    if (["InvalidStateError", "NotAllowedError"].includes(error.name)) break;
                }
            }
            return failed ? "failed" : "complete";
        } catch (error) {
            if (signal.aborted) return "cancelled";
            if (error.name === "NotAllowedError") return "needsDownload";
            console.warn("[Utelity] Could not start on-device translation", error.name);
            return "failed";
        } finally {
            flush();
            try {
                session?.destroy();
            } catch (error) {
                if (!signal.aborted) console.warn("[Utelity] Failed to close translator", error.name);
            }
        }
    }

    return { lookup, translate, flush };
}
