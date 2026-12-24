# All five final GIF loops passed visual inspection

The recordings use source commit `174b99b70a31c07318197589ab7c4b3f871089ac`.
Capture finished on 24 December 2026 at 06:11:02 UTC. Chromium 161.0.8219.4 and
Playwright 1.66.1 ran the application at 1280×900. Every export keeps the
full raw duration at normal speed and does not omit a range.
The [manifest](../../demo/public-service/recordings.json) binds code, styles, source
archives, model report, raw videos and exports to their exact hashes.

The lab now shows the day that its records were saved, 12 October 2026, and a box
that uses today's date instead. The host experiment ran again with the same text on
all 63 rows. An AI agent read 12 evenly spaced frames of each clip, and a script
checked every frame for a blank picture. The agent did not find a blank frame, a
broken layout or an error text. The maintainer has not watched these clips yet.

| Clip             | Duration | Result                                                                                                   |
| ---------------- | -------: | -------------------------------------------------------------------------------------------------------- |
| replay-pack      |  12.80 s | PASS. Shows the 26-case sequential run, 26/26 result and all cases.                                      |
| evidence-lab     |  17.88 s | PASS. Shows a Filipino question, the dated record, doubt recheck and source text.                        |
| source-workbench |  23.72 s | PASS. Shows the historical change from 21 to 23 August 2024, then rollback to 21 August.                 |
| model-controls   |  23.52 s | PASS. Shows recorded model text, token-limit stop, fallback status and the complete source-record reply. |
| demo-kit         |  12.04 s | PASS. Shows the reproduction command, prerequisites, code and corpus hashes, and source-pack download.   |

The workbench distinguishes the signed proclamation from its dated covering memo.
The amendment uses the archived circular that reports the proclamation change.
Historical and local-only labels stay visible. The model view labels its outputs as
recorded results. Its failed retrieved-model fact checks and controlled fallbacks stay
visible. Browser playback does not call a model.

| Released GIF         | SHA-256                                                            |
| -------------------- | ------------------------------------------------------------------ |
| replay-pack.gif      | `6d3695168610ec67073faeedd85aa8b1c5711c4eaa0f8f852250f79cc32522a3` |
| evidence-lab.gif     | `ee7745b171a0163232ab258470db5ab3d860d19b3e81c7d1086ed4380f74cc1e` |
| source-workbench.gif | `5b6dfbe4a01081f53ae3527a3c34617942830a5571d93907084929e4b753c1af` |
| model-controls.gif   | `c19dd5231c8e8be3295b47e36c8ce9d79dd58de3e07f44207ac79b45f9ed1ea4` |
| demo-kit.gif         | `adb4a0d59d3e89f2e1e393827e501b77a797255ef8472e7f8c9b711a77eae45f` |

Raw videos, screenshots, downloads and loop-review frames stay in ignored run
directories. The [guide](../../docs/public-service-showcase.md) explains how to
create them. This review approves only the released hashes above. Separate
reproduction media keep their unreviewed flags.
