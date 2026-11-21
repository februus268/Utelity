# Event Source Inventory

## Strategy: Youth HCMUTE as the primary source

**MVP primary source:** [Youth HCMUTE](https://youth.hcmute.edu.vn/), a publicly viewable university youth-activities portal. The project owner observed that it lists events without login and loads details within the same page. Browser DevTools revealed a paginated JSON endpoint; automatic reuse in production is **not yet authorized or validated**.

**Scope decision:** Youth HCMUTE supplies the current event feed. Expand coverage using original announcements from HCM-UTE faculties, their Youth Union and Student Association channels, and organizers linked by those units. Use the university's [faculty directory](https://sao.hcmute.edu.vn/Resources/Docs/SubDomain/sao/Quy%20%C4%91%E1%BB%8Bnh%20hi%E1%BB%87n%20h%C3%A0nh/SO%20TAY%20SV%202025%20%28final%29.pdf) to track coverage. DambacaiDRL has been dropped as an ingestion target.

## MVP primary source

| Source | Type | URL | Evidence observed | Source status | MVP priority |
| --- | --- | --- | --- | --- | --- |
| Youth HCMUTE | University youth activities portal | https://youth.hcmute.edu.vn/ | Browser-observed JSON response contains approved events with explicit `quyenLoiThamGia: "Điểm rèn luyện"`; examples below | Content observed; automated access and completeness unverified | P0 |

### Event-level evidence captured during UTL-002/003

These records were present in a single page-0 response shared by the project owner on 2026-11-21. These are examples of DRL wording, **not proof that registrations are still open**. The portal did not expose a per-event URL in the captured material; use its event ID for traceability and its `linkTruyenThong` when populated.

| Event | Source event ID | DRL evidence | Approval | Linked announcement |
| --- | --- | --- | --- | --- |
| MasterChef 2026 — Faculty of Economics | `6af1a65f19161008475e1e3d` | `quyenLoiThamGia: "Điểm rèn luyện"`; description explicitly states DRL credit under participation benefits | `daDuyet: true` | https://www.facebook.com/share/p/1Fi9JuAoAF/ |
| FAE Unity Camp — Season 3 (2026) | `6afd63d819161008475e1eb2` | `quyenLoiThamGia: "Điểm rèn luyện"` | `daDuyet: true` | https://www.facebook.com/share/p/19uqdTzHj3/ |
| AI in Economics 2026 | `6af1a97519161008475e1e41` | `quyenLoiThamGia: "Điểm rèn luyện"`; description explicitly mentions DRL credit | `daDuyet: true` | https://www.facebook.com/share/p/19nX661VTB/ |

**CTXH example:** The 2026 blood-donation support event (`6af459ec19161008475e1e47`) has `hoatDong.tinhDiem: true` but `quyenLoiThamGia: "Điểm CTXH"`. CTXH must not be interpreted as confirmed DRL eligibility.

**Verification boundary:** The JSON was captured from the portal interface, not independently checked against each linked Facebook post. For MVP, explicit portal event benefits are candidate evidence subject to validation. Preserve exact evidence and source identifiers; never infer a numeric score.

## Faculty sources — candidates for expansion

| Unit | Original channels already identified | Evidence and access |
| --- | --- | --- |
| Civil Engineering | [Faculty website](https://fce.hcmute.edu.vn/), [faculty Facebook page](https://www.facebook.com/khoaxaydungHCMUTE), [Youth Union / Student Association](https://www.facebook.com/FCE.Media/) | The [faculty website links to the Youth Union page](https://fce.hcmute.edu.vn/?ArticleId=1947a475-a9aa-4e42-af90-ff79b6ae65f3) and [publishes dated event announcements](https://fce.hcmute.edu.vn/?ArticleId=c4293b42-b772-461f-b935-5df453e5dcec). First candidate for testing website ingestion. |
| Information Technology | [Faculty website](https://fit.hcmute.edu.vn/), [faculty Facebook page](https://www.facebook.com/fit.hcmute.edu.vn), [Youth Union / Student Association](https://www.facebook.com/DoanHoiITUTE) | Both Facebook channels are listed in the [faculty handbook](https://fit.hcmute.edu.vn/Resources/Docs/SubDomain/fit/2024/SO%20TAY%20SV%202024%20-%20phathanh_T11.pdf). The website has event notices. |
| Foreign Languages | [Faculty website](https://ffl.hcmute.edu.vn/), [Youth Union / Student Association](https://www.facebook.com/youth.ffl.hcmute/) | The [faculty Youth Union introduction](https://ffl.hcmute.edu.vn/en/node/532) links to the Facebook page. Event coverage on the website is unverified. |
| Economics | [Faculty website Youth Union category](https://fe.hcmute.edu.vn/en/post/category/doan-hoi) | Public category is readable. Event coverage and the current official Facebook URL need verification. |

Direct access to the original posts still depends on the channel. Faculty websites can be evaluated independently for readable event notices or feeds. Facebook ingestion awaits an authorized API or a feed supplied by the organizer. A faculty website may cover only a subset of the posts on its Facebook page.

### How to combine sources

- Match by a shared official event ID or event-specific URL where available. Otherwise require a strong match on normalized title, event date, and organizer or venue.
- For a confirmed match, retain existing Youth HCMUTE values and fill only empty fields from the original faculty or organizer announcement. Keep a link to the source of each added field.
- For a faculty-only event, require explicit evidence of a future start date and a link to the original announcement. Preserve stated registration details and benefits.

### Historical aggregator samples

Four screenshots supplied on 2026-11-21 illustrate the kinds of information available: event title, organizer, event date, venue, original announcement and participation form. None yielded a confirmed match in the Youth HCMUTE catalog inspected that day.

- Distinguish a submission form for a minigame from a registration form for an event.
- Keep training-point eligibility unknown when the post uses a question mark or explicitly says it has no confirmation.
- A form can close early when capacity is reached. Leave the registration deadline unknown when no date is given.
- Use the original organizer announcement as a reference. Extract complete link targets from the post data instead of reconstructing links truncated in screenshots.

## Other saved channels — scope and access to verify

The project owner collected these additional URLs. Some represent university-wide services or channels. Verify the publisher and event coverage before including them.

| Source name / identifier | Type | URL | Status |
| --- | --- | --- | --- |
| FAE Team HCMUTE | Facebook page | https://www.facebook.com/faeteam.hcmute | Unverified |
| Profile 61586710520103 | Facebook profile/page | https://www.facebook.com/profile.php?id=61586710520103 | Unverified |
| HCMUTE | Facebook page | https://www.facebook.com/hcmute.edu.vn | Unverified |
| xtnhcmute | Facebook page | https://www.facebook.com/xtnhcmute | Unverified |
| tuoi tre HCMUTE | Facebook page | https://www.facebook.com/tuoitreHCMUTE | Unverified |
| UTE SAO | Facebook page | https://www.facebook.com/ute.sao | Unverified |
| Khoa In va Truyen thong | Facebook page | https://www.facebook.com/KhoaInvaTruyenthong | Unverified |
| youthute23 | Facebook page | https://www.facebook.com/youthute23 | Unverified |

## Publication and future-source rules

1. Display approved, active events with any participation benefit, including DRL, CTXH, or unspecified benefits.
2. Preserve source event ID, original content/benefit excerpt, observation timestamp and announcement link when available.
3. Never equate `tinhDiem: true`, a certificate, or CTXH credit with DRL.
4. Missing numeric DRL points are acceptable. Do not invent them.
5. Check whether events are still actionable using registration deadlines, not merely event dates.
6. Verify permission, access limits, and source completeness before claiming production-ready continuous updates.

See [Ingestion Feasibility](../research/ingestion-feasibility.md).
