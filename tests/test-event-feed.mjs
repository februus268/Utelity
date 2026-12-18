import assert from "node:assert/strict";
import test from "node:test";
import { fetchYouthEvents } from "../extension/youth-events.js";
import { eventCutoff, fetchEventSnapshot, isFreshSnapshot, isSnapshot, registrationStatus, snapshotKey } from "../extension/events-api.js";
import { createEventTranslator } from "../extension/event-translation.js";

const iso = time => new Date(time).toISOString();
const hours = count => count * 60 * 60 * 1000;
const record = (id, time, fields = {}) => ({
    id, tenChuongTrinh: `Event ${id}`, daDuyet: true, trangThai: true,
    thoiGianDienRa: { thoiGianBatDau: iso(time) },
    ...fields,
});

test("preserves public benefit evidence, cover IDs and timezone-aware dates", async t => {
    const now = Date.parse("2026-12-22T00:00:00Z");
    const start = "2026-12-24T09:00:00+07:00";
    const coverId = "6afe743119161008475e1ebd";
    const dates = [
        record("drl", Date.parse(start), {
            quyenLoiThamGia: "  Điểm rèn luyện  ", anhBia: coverId,
            thoiGianDienRa: { thoiGianBatDau: start, thoiGianKetThuc: null },
            thoiGianDangKy: { thoiGianBatDau: "2026-12-23T09:00:00+07:00", thoiGianKetThuc: null },
        }),
        record("ctxh", Date.parse(start), { quyenLoiThamGia: "Điểm CTXH", anhBia: "../../invalid" }),
        record("missing", Date.parse(start), { hoatDong: { tinhDiem: true } }),
        record("negative", Date.parse(start), { quyenLoiThamGia: "Không có điểm rèn luyện" }),
    ];
    t.mock.method(globalThis, "fetch", async () => Response.json({ number: 0, totalPages: 1, content: dates }));
    const events = Object.fromEntries((await fetchYouthEvents(now)).map(event => [event.source_event_id, event]));
    assert.equal(events.drl.participation_benefits, "Điểm rèn luyện");
    assert.equal(events.ctxh.participation_benefits, "Điểm CTXH");
    assert.equal(events.missing.participation_benefits, null);
    assert.equal(events.negative.participation_benefits, "Không có điểm rèn luyện");
    assert.equal(events.drl.cover_image_url, `https://api.hcmute.edu.vn:8443/zuul/youth-hcmute/rest/file/view/${coverId}`);
    assert.equal(events.ctxh.cover_image_url, null);
    assert.equal(events.missing.cover_image_url, null);
    assert.equal(events.drl.event_starts_at, "2026-12-24T02:00:00.000Z");
    assert.equal(events.drl.registration_starts_at, "2026-12-23T02:00:00.000Z");
    assert.equal(events.drl.event_ends_at, null);
    assert.equal(events.drl.registration_ends_at, null);
});

test("does not infer an event clock from registration text", async t => {
    const now = Date.now();
    t.mock.method(globalThis, "fetch", async () => Response.json({
        number: 0, totalPages: 1,
        content: [record("date-only", now + hours(2), {
            moTa: "Thời gian: 24/12/2026\nThời gian đăng ký: đến 23:59",
        })],
    }));
    const [event] = await fetchYouthEvents(now);
    assert.equal(event.event_time_text, null);
    assert.equal(event.registration_url, null);
    assert.equal(event.rules_url, null);
});

test("rejects malformed page content and timezone-free event starts", async t => {
    const now = Date.now();
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ number: 0, totalPages: 1, content: {} }));
    await assert.rejects(fetchYouthEvents(now), /pagination/);
    fetch.mock.mockImplementation(async () => Response.json({ number: 0, totalPages: 1,
        content: [record("no-offset", now + hours(1), { thoiGianDienRa: { thoiGianBatDau: "2026-12-24T09:00:00" } })],
    }));
    await assert.rejects(fetchYouthEvents(now), /invalid event start time/);
});

test("reads the sorted Youth JSON API and emits only approved public event fields", async t => {
    const now = Date.now();
    const dates = [record("hidden", now + hours(5), { daDuyet: false }),
        record("youth", now + hours(3), {
            quyenLoiThamGia: "Điểm rèn luyện",
            moTa: "- Thể lệ: https://example.org/rules\n- Form đăng ký: https://forms.gle/demo.\n- Thời gian: 07g30 đến 11g30",
            sinhVienDangKys: [{ email: "private@example.org" }],
        }),
        record("past-1", now - hours(1)),
        record("past-2", now - hours(2))];
    const mocked = t.mock.method(globalThis, "fetch", async (url, init) => {
        const target = new URL(url);
        assert.equal(target.hostname, "api.hcmute.edu.vn");
        assert.equal(target.port, "8443");
        assert.equal(target.searchParams.get("sort"), "desc");
        assert.equal(init.method, "POST");
        assert.deepEqual(JSON.parse(init.body), { search: "", nguoiTao: "" });
        return Response.json({ number: 0, totalPages: 45, content: dates });
    });
    const events = await fetchYouthEvents(now);
    assert.equal(mocked.mock.callCount(), 1);
    assert.deepEqual(events.map(item => item.source_event_id), ["youth"]);
    assert.equal(events[0].participation_benefits, "Điểm rèn luyện");
    assert.equal(events[0].registration_url, "https://forms.gle/demo");
    assert.equal(events[0].rules_url, "https://example.org/rules");
    assert.equal(events[0].event_time_text, "07g30 đến 11g30");
    assert.doesNotMatch(JSON.stringify(events), /private@example\.org|sinhVienDangKys/);
});

test("reads another page when needed and ignores superseded records", async t => {
    const now = Date.now();
    const pages = [
        [record("duplicate", now + hours(5), { lastModifiedDate: iso(now - hours(2)) })],
        [record("duplicate", now + hours(4), { lastModifiedDate: iso(now), trangThai: false }), record("upcoming", now + hours(2))],
    ];
    t.mock.method(globalThis, "fetch", async url => {
        const number = Number(new URL(url).searchParams.get("page"));
        return Response.json({ number, totalPages: 2, content: pages[number] });
    });
    assert.deepEqual((await fetchYouthEvents(now)).map(event => event.source_event_id), ["upcoming"]);
});

test("rejects broken pagination and out-of-order dates instead of treating them as empty", async t => {
    const now = Date.now();
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ number: 1, totalPages: 2, content: [] }));
    await assert.rejects(fetchYouthEvents(now), /pagination/);
    fetch.mock.mockImplementation(async () => Response.json({
        number: 0, totalPages: 1, content: [record("first", now + hours(1)), record("second", now + hours(2))],
    }));
    await assert.rejects(fetchYouthEvents(now), /dates out of order/);
});

test("rejects malformed events instead of publishing an empty or partial snapshot", async t => {
    const now = Date.now();
    const valid = record("valid", now + hours(2));
    const malformed = [
        {},
        { ...valid, id: "" },
        { ...valid, tenChuongTrinh: "" },
        { ...valid, daDuyet: undefined },
        { ...valid, trangThai: "true" },
        { ...valid, thoiGianDienRa: "invalid" },
        { ...valid, thoiGianDienRa: { thoiGianBatDau: "invalid" } },
    ];
    const fetch = t.mock.method(globalThis, "fetch");
    for (const event of malformed) {
        for (const content of [[event], [valid, event]]) {
            fetch.mock.mockImplementation(async () => Response.json({ number: 0, totalPages: 1, content }));
            await assert.rejects(fetchEventSnapshot(AbortSignal.timeout(1000)), { message: "payload" });
        }
    }
});

test("accepts valid undated, inactive and elapsed events without publishing them", async t => {
    const now = Date.now();
    t.mock.method(globalThis, "fetch", async () => Response.json({
        number: 0, totalPages: 1, last: true,
        content: [
            record("undated", now, { thoiGianDienRa: null }),
            record("inactive", now + hours(2), { trangThai: false }),
            record("past", now - hours(1)),
        ],
    }));
    assert.deepEqual(await fetchYouthEvents(now), []);
});

test("rejects contradictory last flags and unexpected empty pages", async t => {
    const now = Date.now();
    const upcoming = record("upcoming", now + hours(2));
    const fetch = t.mock.method(globalThis, "fetch");
    for (const page of [
        { number: 0, totalPages: 2, last: true, content: [upcoming] },
        { number: 0, totalPages: 1, last: false, content: [upcoming] },
        { number: 0, totalPages: 1, last: "true", content: [upcoming] },
        { number: 0, totalPages: 0, last: false, content: [] },
        { number: 0, totalPages: 2, last: false, content: [] },
    ]) {
        fetch.mock.mockImplementation(async () => Response.json(page));
        await assert.rejects(fetchEventSnapshot(AbortSignal.timeout(1000)), { message: "payload" });
    }
    fetch.mock.mockImplementation(async url => {
        const number = Number(new URL(url).searchParams.get("page"));
        return Response.json(number === 0
            ? { number, totalPages: 2, last: false, content: [upcoming] }
            : { number, totalPages: 2, last: false, content: [record("later-page", now + hours(1))] });
    });
    await assert.rejects(fetchEventSnapshot(AbortSignal.timeout(1000)), { message: "payload" });
});

test("follows a consistent last flag through to the final page", async t => {
    const now = Date.now();
    const fetch = t.mock.method(globalThis, "fetch", async url => {
        const number = Number(new URL(url).searchParams.get("page"));
        return Response.json({
            number, totalPages: 2, last: number === 1,
            content: [record(String(number), now + hours(2 - number))],
        });
    });
    assert.deepEqual((await fetchYouthEvents(now)).map(event => event.source_event_id), ["1", "0"]);
    assert.equal(fetch.mock.callCount(), 2);
});

const now = Date.parse("2026-11-29T10:00:00Z");
const deadline = new Date(now + 3600000).toISOString();

test("returns a legitimate empty Youth response and uses no other host", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ number: 0, totalPages: 0, last: true, content: [] }));
    const snapshot = await fetchEventSnapshot(AbortSignal.timeout(1000));
    assert.deepEqual(snapshot.events, []);
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(isFreshSnapshot(snapshot), true);
    assert.equal(isFreshSnapshot({ ...snapshot, fetchedAt: Date.now() + 120000 }), false);
});

test("distinguishes failing API requests from an empty list", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
    await assert.rejects(fetchEventSnapshot(AbortSignal.timeout(1000)), { message: "server" });
    fetch.mock.mockImplementation(async () => new Response("<html/>"));
    await assert.rejects(fetchEventSnapshot(AbortSignal.timeout(1000)), { message: "payload" });
    fetch.mock.mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
    await assert.rejects(fetchEventSnapshot(AbortSignal.timeout(1000)), { message: "network" });
});

test("recognizes a deadline-only registration and filters cached non-Youth records", () => {
    const event = { source: "youth_hcmute", registration_url: "https://forms.gle/demo", registration_ends_at: deadline, event_starts_at: deadline };
    assert.equal(registrationStatus(event, now), "open");
    assert.equal(registrationStatus(event, Date.parse(deadline)), "closed");
    assert.equal(eventCutoff(event), Date.parse(deadline));
    assert.ok(Number.isNaN(eventCutoff({ ...event, source: "facebook" })));
});

test("extracts explicitly labeled registration links across common description formats", async t => {
    const now = Date.now();
    const cases = [
        ["🔗 Link đăng kí tại https://forms.gle/one", "https://forms.gle/one", null],
        ["Để đăng ký, hãy truy cập https://forms.gle/inline", "https://forms.gle/inline", null],
        ["**Đăng ký tham gia**\n\n- https://forms.gle/two.", "https://forms.gle/two", null],
        ["1. Biểu mẫu đăng ký [Tại đây](https://forms.gle/three)", "https://forms.gle/three", null],
        ["[Đăng ký tại đây](https://example.org/form(1))", "https://example.org/form(1)", null],
        ["<p>Thể lệ: <a href='https://example.org/rules'>xem</a></p><p><a href=\"https://example.org/form?a=1&amp;b=2\">Đăng ký tham gia</a></p>",
            "https://example.org/form?a=1&b=2", "https://example.org/rules"],
        ["Registration form<br><a href='https://example.org/english'>Here</a>",
            "https://example.org/english", null],
        ["Đường link đăng ký:\n[Tại đây](https://forms.gle/next)", "https://forms.gle/next", null],
        ["Hạn đăng ký: 23:59\nLiên hệ: https://example.org/contact\nhttps://forms.gle/unlabeled", null, null],
        ["Đăng ký:\nThể lệ: https://example.org/rules", null, "https://example.org/rules"],
        ["Đăng ký: <a href='javascript:alert(1)'>Bấm vào đây</a>", null, null],
        ["Đăng ký: https://user:pass@example.org/form", null, null],
    ];
    t.mock.method(globalThis, "fetch", async () => Response.json({
        number: 0, totalPages: 1, content: cases.map(([moTa], index) => record(String(index), now + hours(1), { moTa })),
    }));
    const events = await fetchYouthEvents(now);
    for (const event of events) {
        const [description, registration, rules] = cases[Number(event.source_event_id)];
        assert.equal(event.registration_url, registration, description);
        assert.equal(event.rules_url, rules, description);
    }
});

test("reads catalogs larger than the old fixed page limit", async t => {
    const now = Date.now();
    const totalPages = 25;
    const fetch = t.mock.method(globalThis, "fetch", async url => {
        const params = new URL(url).searchParams;
        const number = Number(params.get("page"));
        const size = Number(params.get("size"));
        const content = Array.from({ length: size }, (_, offset) => {
            const index = number * size + offset;
            return record(String(index), now + hours(totalPages * size - index));
        });
        return Response.json({ number, totalPages, last: number === totalPages - 1, content });
    });
    const events = await fetchYouthEvents(now);
    assert.equal(fetch.mock.callCount(), totalPages);
    assert.equal(new URL(fetch.mock.calls[0].arguments[0]).searchParams.get("size"), "50");
    assert.equal(events.length, 1250);
    assert.equal(events[0].source_event_id, "1249");
    assert.equal(events.at(-1).source_event_id, "0");
});

test("rejects a changing page count and respects cancellation during pagination", async t => {
    const now = Date.now();
    const fetch = t.mock.method(globalThis, "fetch", async url => {
        const number = Number(new URL(url).searchParams.get("page"));
        return Response.json({ number, totalPages: 3 + number, content: [record(String(number), now + hours(2 - number))] });
    });
    await assert.rejects(fetchEventSnapshot(AbortSignal.timeout(1000)), { message: "payload" });
    const controller = new AbortController();
    fetch.mock.mockImplementation(async (url, options) => {
        assert.equal(options.signal, controller.signal);
        controller.abort();
        return Response.json({ number: 0, totalPages: 10, content: [record("first", now + hours(1))] });
    });
    await assert.rejects(fetchYouthEvents(now, controller.signal), { name: "AbortError" });
});

test("background reports storage, badge and refresh failures and can retry", async t => {
    const warnings = t.mock.method(console, "warn", () => {});
    const now = Date.now();
    const cached = { events: [{ source: "youth_hcmute", source_event_id: "cached", title: "Cached",
        event_starts_at: iso(now + hours(1)) }], fetchedAt: now };
    const stored = { [snapshotKey]: cached };
    let handler;
    let failedRead = false;
    let failedWrite = false;
    let failedBadge = false;
    let reads = 0;
    let writes = 0;
    let colorFailure = true;
    let colorUpdates = 0;
    const badge = t.mock.fn(async () => {});
    const chrome = {
        runtime: {
            id: "utelity", onInstalled: { addListener() {} }, onStartup: { addListener() {} },
            onMessage: { addListener(listener) { handler = listener; } },
        },
        alarms: { onAlarm: { addListener() {} } },
        storage: { local: {
            async get() {
                reads++;
                if (!failedRead) {
                    failedRead = true;
                    throw new Error("read failed");
                }
                return { ...stored };
            },
            async set(values) {
                writes++;
                if (!failedWrite) {
                    failedWrite = true;
                    throw new Error("write failed");
                }
                Object.assign(stored, values);
            },
        } },
        action: {
            async setBadgeBackgroundColor() {},
            async setBadgeTextColor() {
                colorUpdates++;
                if (colorFailure) throw new Error("color failed");
            },
            async setBadgeText(value) {
                if (!failedBadge) {
                    failedBadge = true;
                    throw new Error("badge failed");
                }
                await badge(value);
            },
        },
    };
    globalThis.chrome = chrome;
    t.after(() => { delete globalThis.chrome; });
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
        number: 0, totalPages: 1, content: [record("upcoming", now + hours(2))],
    }));
    await import("../extension/background.js");
    const sendMessage = message => new Promise(resolve => {
        assert.equal(handler(message, { id: "utelity" }, resolve), true);
    });

    const refreshed = await sendMessage({ type: "refresh-events", force: false });
    assert.equal(refreshed.snapshot.events[0].source_event_id, "upcoming");
    assert.equal(stored[snapshotKey], cached);
    assert.equal(await sendMessage({ type: "events-displayed", ids: [] }), false);
    assert.equal(await sendMessage({ type: "events-displayed", ids: [] }), true);
    assert.equal(badge.mock.callCount(), 1);

    colorFailure = false;
    const beforeWrites = writes;
    assert.equal(await sendMessage({ type: "events-displayed", ids: [] }), true);
    const beforeColors = colorUpdates;
    assert.equal(await sendMessage({ type: "events-displayed", ids: [] }), true);
    assert.equal(writes, beforeWrites);
    assert.equal(colorUpdates, beforeColors);
    assert.equal(badge.mock.callCount(), 1);

    fetch.mock.mockImplementation(async () => { throw new TypeError("network failed"); });
    assert.deepEqual(await sendMessage({ type: "refresh-events", force: true }), { error: "network" });
    assert.equal(stored[snapshotKey], cached);
    const logs = warnings.mock.calls.map(call => call.arguments.join(" ")).join("\n");
    assert.match(logs, /Failed to read event cache/);
    assert.match(logs, /Failed to update event cache or badge.*write failed/);
    assert.match(logs, /Failed to set badge text color/);
    assert.match(logs, /Failed to update event cache or badge.*badge failed/);
    assert.match(logs, /Failed to refresh events: network/);

    let completeFetch;
    fetch.mock.mockImplementation(() => new Promise(resolve => { completeFetch = resolve; }));
    const readsBeforeRefresh = reads;
    const writesBeforeRefresh = writes;
    const fetchesBeforeRefresh = fetch.mock.callCount();
    const first = sendMessage({ type: "refresh-events", force: true });
    const second = sendMessage({ type: "refresh-events", force: true });
    const third = sendMessage({ type: "refresh-events", force: false });
    completeFetch(Response.json({ number: 0, totalPages: 1, content: [record("upcoming", now + hours(2))] }));
    const refreshedTogether = await Promise.all([first, second, third]);
    assert.equal(fetch.mock.callCount() - fetchesBeforeRefresh, 1);
    assert.equal(reads - readsBeforeRefresh, 1);
    assert.equal(writes - writesBeforeRefresh, 1);
    assert.deepEqual(refreshedTogether[0], refreshedTogether[1]);
    assert.deepEqual(refreshedTogether[0], refreshedTogether[2]);
    assert.equal(badge.mock.callCount(), 2);
});

test("uses the same strict snapshot validity for cached and fresh data", () => {
    const now = Date.now();
    const valid = { events: [], fetchedAt: now };
    assert.equal(isSnapshot(valid, now), true);
    assert.equal(isFreshSnapshot(valid, now), true);
    for (const fetchedAt of [0, -1, now + 1, String(now), NaN]) {
        assert.equal(isSnapshot({ ...valid, fetchedAt }, now), false);
        assert.equal(isFreshSnapshot({ ...valid, fetchedAt }, now), false);
    }
    assert.equal(isFreshSnapshot({ ...valid, fetchedAt: now - 300000 }, now), false);
});

test("normalizes only the visible revision while validating all records", async t => {
    const now = Date.now();
    let hiddenReads = 0;
    const hidden = record("hidden", now + hours(5), { daDuyet: false });
    Object.defineProperty(hidden, "moTa", { get() { hiddenReads++; return "Do not parse"; } });
    const latest = record("updated", now + hours(4), { lastModifiedDate: iso(now) });
    const older = record("updated", now + hours(3), { lastModifiedDate: iso(now - hours(1)) });
    Object.defineProperty(older, "moTa", { get() { hiddenReads++; return "Do not parse"; } });
    const past = record("past", now - hours(1));
    Object.defineProperty(past, "moTa", { get() { hiddenReads++; return "Do not parse"; } });
    t.mock.method(globalThis, "fetch", async () => ({
        ok: true,
        json: async () => ({ number: 0, totalPages: 1, content: [hidden, latest, older, past] }),
    }));
    const events = await fetchYouthEvents(now);
    assert.deepEqual(events.map(event => event.source_event_id), ["updated"]);
    assert.equal(hiddenReads, 0);
});

test("popup reuses unchanged event cards and acknowledges each displayed snapshot once", async t => {
    let clock = Date.now();
    t.mock.method(Date, "now", () => clock);
    t.mock.method(console, "warn", () => {});
    const openEvent = {
        source: "youth_hcmute", source_event_id: "open", title: "Sự kiện mở đăng ký", participation_benefits: "Điểm rèn luyện",
        event_starts_at: iso(clock + hours(4)), registration_starts_at: iso(clock - hours(1)),
        registration_ends_at: iso(clock + hours(1)), registration_url: "https://example.org/register",
    };
    const unknownEvent = {
        source: "youth_hcmute", source_event_id: "unknown", title: "Sự kiện chưa rõ",
        event_starts_at: iso(clock + hours(5)),
    };
    let snapshot = { events: [openEvent, unknownEvent], fetchedAt: clock };
    const acknowledged = [];
    let refreshResult;
    let failAcknowledgment = false;
    let redraws = 0;

    function element() {
        return {
            children: [], dataset: {}, hidden: false, disabled: false, listeners: {},
            classList: { toggle() {} },
            append(...children) { this.children.push(...children); },
            replaceChildren() { this.children = []; },
            setAttribute() {},
            addEventListener(type, listener) { this.listeners[type] = listener; },
            get childElementCount() { return this.children.length; },
        };
    }
    const all = element();
    all.dataset.filter = "all";
    const open = element();
    open.dataset.filter = "open";
    const list = element();
    list.replaceChildren = function () { redraws++; this.children = []; };
    const filters = element();
    filters.querySelectorAll = () => [all, open];
    const refresh = element();
    const language = element();
    const selectors = {
        "#refresh": refresh, "#events": list, "#filters": filters,
        "#status": element(), "#freshness": element(), "#language": language,
        "#translation-tools": element(), "#translation-status": element(), "#translate": element(),
    };
    globalThis.document = {
        querySelector: selector => selectors[selector],
        querySelectorAll: () => [],
        createElement: element,
        documentElement: {},
    };
    const storage = new Map();
    globalThis.localStorage = {
        getItem: key => key === snapshotKey ? JSON.stringify(snapshot) : storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
    };
    const translated = new Map([
        ["Sự kiện mở đăng ký", "Open event"], ["Sự kiện chưa rõ", "Unknown event"], ["Tiêu đề cập nhật", "Updated title"],
    ]);
    const translate = t.mock.fn(async source => translated.get(source) ?? source);
    globalThis.Translator = {
        availability: async () => "available",
        create: async () => ({ translate, destroy() {} }),
    };
    globalThis.chrome = {
        storage: { local: { get: async () => ({ [snapshotKey]: snapshot }) } },
        runtime: { sendMessage: async message => {
            if (message.type === "events-displayed") {
                acknowledged.push(message.ids);
                if (failAcknowledgment) {
                    failAcknowledgment = false;
                    return false;
                }
                return true;
            }
            return refreshResult;
        } },
    };
    t.after(() => {
        delete globalThis.document;
        delete globalThis.localStorage;
        delete globalThis.chrome;
        delete globalThis.Translator;
    });
    await import("../extension/popup.js");
    await new Promise(setImmediate);
    assert.equal(redraws, 1);
    assert.equal(list.children.length, 2);
    assert.equal(acknowledged.length, 1);
    assert.equal(all.dataset.count, "2");
    assert.equal(open.dataset.count, "1");
    assert.equal(list.children[0].children[0].dataset.count, "1");

    open.listeners.click();
    assert.equal(redraws, 2);
    open.listeners.click();
    assert.equal(redraws, 2);
    language.listeners.click();
    await new Promise(setImmediate);
    assert.equal(redraws, 3);
    assert.equal(acknowledged.length, 1);
    const firstCard = list.children[0].children[1].children[0].children[0];
    assert.equal(firstCard.children[0].textContent, "Open event");
    assert.equal(firstCard.children[0].title, "Sự kiện mở đăng ký");
    assert.equal(firstCard.children[1].textContent, "Conduct points");
    assert.equal(openEvent.title, "Sự kiện mở đăng ký");
    assert.equal(translate.mock.callCount(), 1);
    assert.equal(selectors["#translation-tools"].hidden, true);

    // The service worker returns a new snapshot with identical event data.
    snapshot = { events: structuredClone(snapshot.events), fetchedAt: clock };
    refreshResult = { snapshot };
    await refresh.listeners.click();
    assert.equal(redraws, 3);
    assert.equal(acknowledged.length, 2);

    // A changed event title needs a redraw; a later registration deadline needs regrouping.
    snapshot = { events: [{ ...openEvent, title: "Tiêu đề cập nhật" }, unknownEvent], fetchedAt: clock };
    refreshResult = { snapshot };
    failAcknowledgment = true;
    await refresh.listeners.click();
    await new Promise(setImmediate);
    assert.equal(redraws, 4);
    assert.equal(list.children[0].children[1].children[0].children[0].children[0].textContent, "Updated title");
    assert.equal(acknowledged.length, 3);
    open.listeners.click();
    assert.equal(redraws, 4);
    assert.equal(acknowledged.length, 4);
    clock += hours(2);
    open.listeners.click();
    assert.equal(redraws, 5);
    assert.equal(list.children[0].children[1].textContent, "No events are currently open for registration.");

    refreshResult = { error: "network" };
    await refresh.listeners.click();
    assert.equal(redraws, 5);
    assert.equal(selectors["#status"].dataset.state, "stale");
    assert.equal(selectors["#freshness"].textContent.startsWith("Showing the saved list."), true);

    all.listeners.click();
    await new Promise(setImmediate);
    assert.equal(translate.mock.callCount(), 3);
    language.listeners.click();
    assert.equal(list.children[0].children[1].children[0].children[0].children[0].textContent, "Sự kiện chưa rõ");
    language.listeners.click();
    await new Promise(setImmediate);
    assert.equal(list.children[0].children[1].children[0].children[0].children[0].textContent, "Unknown event");
    assert.equal(translate.mock.callCount(), 3);
});

test("translates on device and reuses the saved English cache and glossary", async t => {
    const storage = new Map();
    const cache = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
    const translate = t.mock.fn(async text => `EN: ${text}`);
    const destroy = t.mock.fn();
    const create = t.mock.fn(async options => {
        assert.equal(options.sourceLanguage, "vi");
        assert.equal(options.targetLanguage, "en");
        return { translate, destroy };
    });
    const api = { availability: async () => "available", create };
    const service = createEventTranslator({ storage: cache, getApi: () => api });
    assert.equal(service.lookup("  ĐIỂM RÈN LUYỆN  "), "Conduct points");
    assert.equal(service.lookup("Điểm CTXH"), "Community service points");
    const results = new Map();
    const state = await service.translate(() => ["Ngày hội", "Ngày hội", "Điểm CTXH"], {
        signal: new AbortController().signal, onStatus() {}, onTranslation: (source, value) => results.set(source, value),
    });
    assert.equal(state, "complete");
    assert.equal(results.get("Ngày hội"), "EN: Ngày hội");
    assert.equal(results.get("Điểm CTXH"), "Community service points");
    assert.equal(translate.mock.callCount(), 1);
    assert.equal(create.mock.callCount(), 1);
    assert.equal(destroy.mock.callCount(), 1);
    const reopened = createEventTranslator({ storage: cache, getApi: () => undefined });
    assert.equal(reopened.lookup("Ngày hội"), "EN: Ngày hội");
    assert.equal(reopened.lookup("Ngày hội mới"), undefined);
});

test("requires a user gesture for the first model download and reports progress", async t => {
    const statuses = [];
    let active = false;
    const create = t.mock.fn(async options => {
        options.monitor({ addEventListener(name, handler) {
            assert.equal(name, "downloadprogress");
            handler({ loaded: .5 });
        } });
        return { translate: async () => "Workshop", destroy() {} };
    });
    const api = { availability: async () => "downloadable", create };
    const service = createEventTranslator({ storage: { getItem: () => null, setItem() {} }, getApi: () => api, hasActivation: () => active });
    const options = { signal: new AbortController().signal, onStatus: (...status) => statuses.push(status), onTranslation() {} };
    assert.equal(await service.translate(() => ["Hội thảo"], options), "needsDownload");
    assert.equal(create.mock.callCount(), 0);
    active = true;
    assert.equal(await service.translate(() => ["Hội thảo"], options), "complete");
    assert.equal(service.lookup("Hội thảo"), "Workshop");
    assert.deepEqual(statuses, [["downloading"], ["downloading", 50], ["translating"]]);
});

test("keeps originals on unsupported browsers, per-item errors and cancellation", async t => {
    t.mock.method(console, "warn", () => {});
    const storage = { getItem: () => null, setItem() {} };
    const options = { signal: new AbortController().signal, onStatus() {}, onTranslation() {} };
    const unsupported = createEventTranslator({ storage, getApi: () => undefined });
    assert.equal(await unsupported.translate(() => ["Hội thảo"], options), "unsupported");
    assert.equal(unsupported.lookup("Hội thảo"), undefined);
    const create = t.mock.fn(async () => ({
        async translate(text) {
            if (text === "Thất bại") throw new Error("Test failure");
            return "Success";
        }, destroy() {},
    }));
    const service = createEventTranslator({ storage, getApi: () => ({ availability: async () => "available", create }) });
    assert.equal(await service.translate(() => ["Thất bại", "Thành công"], options), "failed");
    assert.equal(service.lookup("Thất bại"), undefined);
    assert.equal(service.lookup("Thành công"), "Success");

    const controller = new AbortController();
    const cancelled = createEventTranslator({ storage, getApi: () => ({ availability: async () => "available", create: async () => ({
        async translate() { controller.abort(); return "Must not be stored"; }, destroy() {},
    }) }) });
    assert.equal(await cancelled.translate(() => ["Đã dừng"], { ...options, signal: controller.signal }), "cancelled");
    assert.equal(cancelled.lookup("Đã dừng"), undefined);
});

test("translation follows the current rendered texts when the feed changes", async t => {
    const pending = new Set(["Sự kiện cũ", "Đã ẩn"]);
    let finishFirst;
    const translate = t.mock.fn(text => text === "Sự kiện cũ"
        ? new Promise(resolve => { finishFirst = resolve; })
        : Promise.resolve("New event"));
    const service = createEventTranslator({
        storage: { getItem: () => null, setItem() {} },
        getApi: () => ({ availability: async () => "available", create: async () => ({ translate, destroy() {} }) }),
    });
    const task = service.translate(() => pending.values(), {
        signal: new AbortController().signal, onStatus() {}, onTranslation: source => pending.delete(source),
    });
    await new Promise(setImmediate);
    pending.clear();
    pending.add("Sự kiện mới");
    finishFirst("Old event");
    assert.equal(await task, "complete");
    assert.equal(service.lookup("Sự kiện mới"), "New event");
    assert.equal(pending.size, 0);
    assert.deepEqual(translate.mock.calls.map(call => call.arguments[0]), ["Sự kiện cũ", "Sự kiện mới"]);
});
