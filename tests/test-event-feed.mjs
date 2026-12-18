import assert from "node:assert/strict";
import test from "node:test";
import { fetchYouthEvents } from "../extension/youth-events.js";
import { eventCutoff, fetchEventSnapshot, isFreshSnapshot, registrationStatus } from "../extension/events-api.js";

const iso = time => new Date(time).toISOString();
const hours = count => count * 60 * 60 * 1000;
const record = (id, time, fields = {}) => ({
    id, tenChuongTrinh: `Event ${id}`, daDuyet: true, trangThai: true,
    thoiGianDienRa: { thoiGianBatDau: iso(time) },
    ...fields,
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
