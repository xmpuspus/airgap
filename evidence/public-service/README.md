# Fetched sources and actual executions

The eleven JSON archives under `sources/` contain text from public web pages. Six are from
2026-10-09, two are from 2026-10-12, and three are from 2026-12-25.
Each archive records its URL, retrieval time and extraction method. Hashes in the records
identify the exact archive bytes. The archives disclose that they are extracted text,
not original response bytes. No government backend or citizen transaction was simulated.

| Saved text                                             | Authority and use                                    |
| ------------------------------------------------------ | ---------------------------------------------------- |
| [NBI](sources/nbi.json)                                | NBI clearance visit requirements                     |
| [SSS](sources/sss.json)                                | SSS website hotline                                  |
| [PCO SONA](sources/president.json)                     | President named in the 2026-07-27 transcript         |
| [DFA portal](sources/passport-application.json)        | Free passport appointments at the official portal    |
| [DFA charter](sources/passport-fee.json)               | Dated 2022 fee table; current payable fee unverified |
| [Proclamation 1006](sources/holidays.json)             | Ten regular holidays listed for 2026                 |
| [PCO announcement of 368](sources/historical368.json)  | Original 2024 Ninoy Aquino Day date                  |
| [Proclamation 665](sources/historical665.json)         | Full legal amendment moving that observance          |
| [PCO cabinet change](sources/dict-cabinet-change.json) | DICT Secretary resignation accepted, 2026-10-11      |
| [PCO ghost internet](sources/ghost-internet.json)      | Ombudsman investigation statement, 2026-09-25        |
| [PNA DICT chief](sources/dict-new-chief.json)          | New DICT Secretary, report of 2026-12-15             |

## On 2026-12-25 an AI agent read a public page for seven of the nine current records

| Record                  | Page that the agent read                                                                                                   | Result                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `req-002`               | [NBI](https://nbi.gov.ph/nbi-clearance/)                                                                                   | Same text at a new address, saved again         |
| `hol-001`               | [Official Gazette](https://www.officialgazette.gov.ph/nationwide-holidays/2026/)                                           | Same dates. It replaces an address that is gone |
| `hot-005`               | [SSS](https://www.sss.gov.ph/)                                                                                             | Same hotline                                    |
| `fee-011` and `svc-011` | [DFA passport questions](https://consular.dfa.gov.ph/passport-faq/)                                                        | Same fees, and appointments are still free      |
| `off-010`               | [PNA on the DICT](https://www.pna.gov.ph/article/de-claro-gets-ca-nod-as-dict-chief)                                       | New record                                      |
| `off-001`               | [PNA on the Vice President](https://www.pna.gov.ph/article/vp-sotto-eyes-consensus-builder-role-under-pbbm-administration) | Same President                                  |
| `off-006` and `off-009` | None, because the PCO site asks for a human check                                                                          | Dated releases of the past. The same facts      |

All nine records have the new review deadline, 2027-01-25. In these records, the `asOf` date is the day of the
saved source text, so `off-006` and `off-009` still show October. `off-006` also gives the date on which the
Commission on Appointments confirmed the new Secretary. That date comes from the source of `off-010`.

This review replaced the text in `sources/nbi.json` and `sources/holidays.json`. The five older reports,
`experiment-*.json`, cite the text from October. To read it, use
`git show c640c53:evidence/public-service/sources/nbi.json`, or the same command with `holidays.json`.

The workbench uses the actual [Customs PDF](sources/boc-ocom-memo-01-2024.pdf)
with Proclamation 368 attached on pages 2–4, and the one-page
[BIR Circular 102-2024](sources/bir-rmc-102-2024.pdf). The latter reports Proclamation
665's amendment; it does not include that proclamation as an attachment. The original
proclamation was signed on 11 October 2023. The circular is dated 16 August 2024.
The old search-extracted archives above are retained as research evidence.

PDF hashes identify exact bytes downloaded from the government URLs. Separate `.ocr.json`
files contain unedited OCR, page numbers, PDF hashes and tool identity. The three proclamation
pages and the circular image were read against the scans. OCR has transcription
errors elsewhere on the pages, so only the visually checked Ninoy Aquino Day excerpts
enter the workbench. `python3 scripts/public-source-ocr.py` repeats extraction with Poppler
and Tesseract; changed extraction bytes require a new hash and review before packaging.

The [2025 calendar PDF](sources/boc-cmc-185-2024.pdf) contains Proclamation 727,
signed 30 October 2024, attached to Customs Circular 185-2024 dated 14 November.
All four pages were read from the original scan. Its separate
[unedited OCR](sources/boc-cmc-185-2024.ocr.json) records Tesseract 5.5.1 and the PDF hash.
The [expiry regression](../../validation/public-service-expiry.json) uses its explicit
2025 scope to set application validity through 31 December 2025. This is an application
policy, not a claim that the proclamation was legally repealed. With the real 2026 clock,
that record alone refuses a current-year question. Adding the checked 2026 record with
a maintainer-written catalogue rollover relation returns the current record in either input order.
This regression record stays outside the model corpus.

[The current experiment](experiment.json) publishes all 63 measured rows. Its embedded
criteria identify the fact checks used for that run. Model, core, corpus, runner and criteria
hashes let the verifier reject stale results. These are host CPU measurements, not a fresh
native application run.

The [output review](experiment-review.md) of the earlier 54-row run separates fact checks, valid short
answers rejected by those checks, truncation and deterministic fallbacks. It includes the
exact reviewed report hash and measured host timings.

[The Metal failure](experiment-metal-unavailable.json) retains the actual initialization
errors. `experiment-cpu-interrupted.jsonl` retains actual rows from a CPU run that stopped
during repeated context disposal. [The pre-review run](experiment-pre-review.json) used
earlier matching and fact criteria; its scores are not the current result. The final runner
uses one context with chat history reset, checks all ten holiday dates and preserves
punctuation when testing a verbatim record. Earlier results have not been relabeled.

[The source-review run](experiment-pre-source-review.json) precedes removal of an unsupported
passport instruction. [The next run](experiment-before-stop-metadata.json) uses the corrected
record but predates collection of actual generation stop reasons. Both are retained; only
`experiment.json` is the current comparison. Its token-limit counts are separate from fact
checks because a truncated response can contain all the required words.

Browser screenshots and raw videos stay under ignored `tmp/` paths. Each capture uses
committed source, measured browser output and uncut video. The
[visual review](visual-review.md) records screenshot and full-loop inspection. The
[check record](verification.md) lists the commands and their observed results.
