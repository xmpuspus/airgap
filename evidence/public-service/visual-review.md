# All five final GIF loops passed visual inspection

The recordings use source commit `d9d001f763b059eb3f946eb0a3b336b6a3689445`.
Capture finished on 25 December 2026 at 02:17:10 UTC. Chromium 161.0.8219.4 and
Playwright 1.66.1 ran the application at 1280×900. Every export keeps the
full raw duration at normal speed and does not omit a range.
The [manifest](../../demo/public-service/recordings.json) binds code, styles, source
archives, model report, raw videos and exports to their exact hashes.

The lab now shows the day of the last review of its records, 25 December 2026. It has
nine records and 29 cases. The host experiment ran again on the new records. The model
alone now passes 17 of 21 fact checks, and it passed 16 before. An AI agent read 12 evenly
spaced frames of each clip, and a script checked all 898 frames for a flat color. The
agent did not find a blank frame, a broken layout or an error text. The maintainer has
not watched these clips yet.

| Clip             | Duration | Result                                                                                                   |
| ---------------- | -------: | -------------------------------------------------------------------------------------------------------- |
| replay-pack      |  12.80 s | PASS. Shows the 29-case sequential run, 29/29 result and all cases.                                      |
| evidence-lab     |  17.88 s | PASS. Shows a Filipino question, the dated record, doubt recheck and source text.                        |
| source-workbench |  23.64 s | PASS. Shows the historical change from 21 to 23 August 2024, then rollback to 21 August.                 |
| model-controls   |  23.48 s | PASS. Shows recorded model text, token-limit stop, fallback status and the complete source-record reply. |
| demo-kit         |  12.00 s | PASS. Shows the command, prerequisites, code and corpus hashes, and the source-pack download button.     |

The demo-kit clip does not show the downloaded file, because the page does not change
after the click. The capture script checks that the file arrives.

The workbench distinguishes the signed proclamation from its dated covering memo.
The amendment uses the archived circular that reports the proclamation change.
Historical and local-only labels stay visible. The model view labels its outputs as
recorded results. Its failed retrieved-model fact checks and controlled fallbacks stay
visible. Browser playback does not call a model.

| Released GIF         | SHA-256                                                            |
| -------------------- | ------------------------------------------------------------------ |
| replay-pack.gif      | `b5216417b1fc7a26a58b0d580adb8c422be185c7a7a653c81073788c1f7f9dff` |
| evidence-lab.gif     | `d21b06371626227ee9f3566e7252ca4ea4960210cf42431e803b7f2aea1f963b` |
| source-workbench.gif | `e4a1b6f4fe2d9584abb95b81cfb0576f2678df4bf706bcab20be3ef32d34822f` |
| model-controls.gif   | `5abccf7e0b17518d9b5f0ecd3c8bdad8b2e4013769b9906ef243d6820031bbec` |
| demo-kit.gif         | `6385fb114f6fcde7aae9ff02f7b7294e98d032e0a338f1e13d63fa5b656e9ee5` |

Raw videos, screenshots, downloads and loop-review frames stay in ignored run
directories. The [guide](../../docs/public-service-showcase.md) explains how to
create them. This review approves only the released hashes above. Separate
reproduction media keep their unreviewed flags.
