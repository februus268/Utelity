# DRL Source Inventory

## Strategy: Single Source First

**MVP primary source:** [Youth HCMUTE](https://youth.hcmute.edu.vn/), a publicly viewable university youth-activities portal. The project owner observed that it lists events without login and loads details within the same page. Browser DevTools revealed a paginated JSON endpoint; automatic reuse in production is **not yet authorized or validated**.

**Scope decision:** Build a reliable ingestion and notification workflow for this source first. Keep other channels as a future multi-source backlog. Do not claim the primary source covers all DRL opportunities.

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

**Counterexample:** The 2026 blood-donation support event (`6af459ec19161008475e1e47`) has `hoatDong.tinhDiem: true` but `quyenLoiThamGia: "Điểm CTXH"`. CTXH must not be interpreted as confirmed DRL eligibility.

**Verification boundary:** The JSON was captured from the portal interface, not independently checked against each linked Facebook post. For MVP, explicit portal event benefits are candidate evidence subject to validation. Preserve exact evidence and source identifiers; never infer a numeric score.

## Future source backlog — not part of MVP ingestion

These 13 candidate URLs were collected by the project owner but have not been independently verified at the post level. Names or affiliations may be tentative.

| Source name / identifier | Type | URL | Status |
| --- | --- | --- | --- |
| DambacaiDRL | Facebook page | https://www.facebook.com/DambacaiDRL | Unverified |
| FAE Team HCMUTE | Facebook page | https://www.facebook.com/faeteam.hcmute | Unverified |
| Profile 61586710520103 | Facebook profile/page | https://www.facebook.com/profile.php?id=61586710520103 | Unverified |
| HCMUTE | Facebook page | https://www.facebook.com/hcmute.edu.vn | Unverified |
| DoanHoiITUTE | Facebook page | https://www.facebook.com/DoanHoiITUTE | Unverified |
| xtnhcmute | Facebook page | https://www.facebook.com/xtnhcmute | Unverified |
| tuoi tre HCMUTE | Facebook page | https://www.facebook.com/tuoitreHCMUTE | Unverified |
| FIT HCMUTE | Facebook page | https://www.facebook.com/fit.hcmute.edu.vn | Unverified |
| UTE SAO | Facebook page | https://www.facebook.com/ute.sao | Unverified |
| Youth FFL HCMUTE | Facebook page | https://www.facebook.com/youth.ffl.hcmute | Unverified |
| Khoa In va Truyen thong | Facebook page | https://www.facebook.com/KhoaInvaTruyenthong | Unverified |
| Khoa Xay dung HCMUTE | Facebook page | https://www.facebook.com/khoaxaydungHCMUTE | Unverified |
| youthute23 | Facebook page | https://www.facebook.com/youthute23 | Unverified |

## Publication and future-source rules

1. Publish only approved, active individual events with **explicit DRL evidence**; a source's general reputation is not enough.
2. Preserve source event ID, original content/benefit excerpt, observation timestamp and announcement link when available.
3. Never equate `tinhDiem: true`, a certificate, or CTXH credit with DRL.
4. Missing numeric DRL points are acceptable. Do not invent them.
5. Check whether events are still actionable using registration deadlines, not merely event dates.
6. Verify permission, access limits, and source completeness before claiming production-ready continuous updates.

See [Ingestion Feasibility](../research/ingestion-feasibility.md).
