# UTL-004 — Youth HCMUTE Ingestion Feasibility

**Status:** Discovery documented; production ingestion is **NOT APPROVED**.  
**Evidence:** Project owner's Chrome DevTools screenshots and a page-0 JSON response captured on 2026-11-21. This document distinguishes observed behavior from assumptions.  
**Primary source:** https://youth.hcmute.edu.vn/

> The DRL-only publication proposal below records the UTL-004 design. See the [current publication policy](../product/requirements.md) for the MVP event feed.

## 1. Observed HTTP contract

| Field | Observed value |
| --- | --- |
| Host | `api.hcmute.edu.vn:8443` |
| Method | `POST` |
| Path | `/youth-hcmute/rest/chuong-trinh/paging` |
| Query keys | `page`, `size`, `search`, `sort`, `column` |
| Query example | `page=0&size=10&search=&sort=&column=` |
| JSON body example | `{"search":"","nguoiTao":"","thoiGianDangKy":"2026-11-21T06:14:33.790Z"}` |
| Response | HTTP 200; JSON object with `content` and pagination metadata |
| One captured result | `totalElements: 13`, `totalPages: 2`, `pageSize: 10`, `pageNumber: 0` |

The browser UI offered page sizes 10, 15, 20 and 50. The URL did not change when event details were expanded. The returned count covers only this particular query, not the entire system.

**Important:** This is a browser-observed, undocumented endpoint, not an officially published third-party API. A successful browser request does not establish permission for server-side polling or redistribution.

## 2. Observed response fields

| Field | Interpretation for Utelity |
| --- | --- |
| `id` | Upstream event identity; candidate deduplication key |
| `tenChuongTrinh`, `moTa` | Event title and description |
| `quyenLoiThamGia` | Primary explicit evidence of DRL eligibility |
| `daDuyet`, `trangThai` | Approval/active flags observed in records; exact semantics require confirmation |
| `thoiGianDangKy.thoiGianBatDau/KetThuc` | Registration window |
| `thoiGianDienRa.thoiGianBatDau/KetThuc` | Event window |
| `diaDiem`, `tag`, `quyMoToChuc` | Venue, tags and scope |
| `hoatDong.tinhDiem` | A scoring flag that is **not sufficient** to prove DRL |
| `linkTruyenThong` | Optional external post link; may be empty |
| `creationDate`, `lastModifiedDate` | Upstream timestamps; some values can be null |
| `content`, `totalPages`, `totalElements`, `last`, `number`, `size` | Pagination data |

Avoid persisting `sinhVienDangKys`, `createdBy`, `lastModifiedBy` or unrelated personal data. The shared response included email addresses; none are needed for public event discovery.

## 3. Confirmed DRL rule

Use deterministic parsing for this structured source; an LLM is not required in the MVP.

**Proposed publication gate (not yet tested):**
- `daDuyet is true` and `trangThai is true`.
- `quyenLoiThamGia` explicitly states `điểm rèn luyện` (normalize whitespace and Unicode before matching); optionally examine explicit DRL wording in `moTa` if the benefits field is blank, with manual review for ambiguity.
- Never treat `hoatDong.tinhDiem: true` alone as proof of DRL.
- `Điểm CTXH` is **not** DRL. A blood-donation support event in the captured response illustrates this difference.
- Numeric points are optional, and AI must not invent them.
- Store evidence text and source ID alongside the normalized event. Distinguish `verified`, `needs_review` and `rejected` statuses before publishing.

**Caveat:** Approval and activity flags are observed, but their exact business meanings are not contractually documented.

## 4. Data sync design (proposal; do not implement yet)

1. Check authorization and acceptable use with the site owner.
2. Retrieve limited pages with bounded size and controlled frequency; page 0 starts the observed numbering.
3. Continue until `last: true` or `totalPages` is exhausted, with defensive limits.
4. Validate payload schema; normalize timestamps to UTC for storage and `Asia/Ho_Chi_Minh` for display.
5. Upsert by stable source identity (e.g. `source = youth_hcmute` plus `id`); compare hashes or `lastModifiedDate` to detect updates.
6. Track event disappearance, cancellations, closed registration windows and stale data without silently deleting records.
7. Publish only confirmed DRL events with clear source traceability.
8. Apply request timeouts, backoff, error alerts and a last-success timestamp. Prevent overlapping sync jobs.

Do **not** assume the current `thoiGianDangKy` filter is a generic updated-since cursor. Its exact query semantics remain unknown.

## 5. Unresolved feasibility and compliance checks

| Question | Current status | Required verification |
| --- | --- | --- |
| Public browser visibility without login | Observed by project owner | Check under a clean session; distinguish website visibility from API access |
| API authentication / CSRF / session dependencies | Unknown | Inspect sanitized request headers and reproducibility without secrets |
| Permission to automate API calls and republish content | Unknown | Review website terms and request permission from the university/site operator where necessary |
| Rate limits, blocking, and acceptable polling interval | Unknown | Seek owner guidance; no stress or bulk tests |
| Query/filter semantics | Partially observed | Verify `thoiGianDangKy`, `nguoiTao`, `search`, `sort`, `column` |
| Historical and faculty-wide coverage | Unknown | Compare a time-bounded sample against known faculty announcements |
| Registration links / original event URLs | Often absent in captured JSON | Determine stable event-navigation strategy |
| Changes to undocumented API contract | Possible | Schema validation, monitoring and graceful degradation |
| Retention/privacy | Not specified | Store minimal public event fields; document retention policy |

## 6. Go / no-go decision

**Discovery: PASS. Production ingestion: NO-GO until permission and access requirements are resolved.**

The captured data is sufficient to plan an API-first ingestion prototype with *saved sample fixtures* and a deterministic parser. It is **not** sufficient to authorize an always-on crawler. If permission is denied, pursue an official feed/partnership or a user-initiated browser-only experience consistent with applicable policies.

## 7. Next engineering task

Design a normalized event schema and unit tests against sanitized local JSON fixtures; cover approved DRL, CTXH-only, missing benefits, null dates, duplicate IDs, timezone conversion, and changed events. No live polling is required for that task.
