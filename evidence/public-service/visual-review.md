# All five final GIF loops passed visual inspection

The recordings use source commit `d44991e359ca3baa8f1b6f2b7b175e4dd91bf322`.
Capture finished on 24 December 2026 at 07:00:23 UTC. Chromium 161.0.8219.4 and
Playwright 1.66.1 ran the application at 1280×900. Every export keeps the
full raw duration at normal speed and does not omit a range.
The [manifest](../../demo/public-service/recordings.json) binds code, styles, source
archives, model report, raw videos and exports to their exact hashes.

The lab now shows the day that its records were saved, 12 October 2026, and a box
that uses today's date instead. The host experiment ran again with the same text on
all 63 rows. An AI agent read 12 evenly spaced frames of each clip, and a script
checked all 900 frames for a flat color. The agent did not find a blank frame, a
broken layout or an error text. The maintainer has not watched these clips yet.

| Clip             | Duration | Result                                                                                                   |
| ---------------- | -------: | -------------------------------------------------------------------------------------------------------- |
| replay-pack      |  12.88 s | PASS. Shows the 26-case sequential run, 26/26 result and all cases.                                      |
| evidence-lab     |  17.92 s | PASS. Shows a Filipino question, the dated record, doubt recheck and source text.                        |
| source-workbench |  23.68 s | PASS. Shows the historical change from 21 to 23 August 2024, then rollback to 21 August.                 |
| model-controls   |  23.52 s | PASS. Shows recorded model text, token-limit stop, fallback status and the complete source-record reply. |
| demo-kit         |  12.04 s | PASS. Shows the command, prerequisites, code and corpus hashes, and the source-pack download button.     |

The demo-kit clip does not show the downloaded file, because the page does not change
after the click. The capture script checks that the file arrives.

The workbench distinguishes the signed proclamation from its dated covering memo.
The amendment uses the archived circular that reports the proclamation change.
Historical and local-only labels stay visible. The model view labels its outputs as
recorded results. Its failed retrieved-model fact checks and controlled fallbacks stay
visible. Browser playback does not call a model.

| Released GIF         | SHA-256                                                            |
| -------------------- | ------------------------------------------------------------------ |
| replay-pack.gif      | `d6ab702479733c82f53458daff858e1e735a919c08ef1438f217df84415bb528` |
| evidence-lab.gif     | `9db922182cb6cc470109811ddeaa1e030a5c96d33068ac3eea6170da14b0f29f` |
| source-workbench.gif | `3ff0fbf14c20f52aeb098136813cc59b6db01c68290e6233dc4b15948b3cb545` |
| model-controls.gif   | `cdf370e6d25a37846cca365120dd06b1bcb931ad0cf78c6e833b952ed7e83cf4` |
| demo-kit.gif         | `684025d2bf68be253446d8523312ec1349953562cc7137c8496dc301eb477a8f` |

Raw videos, screenshots, downloads and loop-review frames stay in ignored run
directories. The [guide](../../docs/public-service-showcase.md) explains how to
create them. This review approves only the released hashes above. Separate
reproduction media keep their unreviewed flags.
