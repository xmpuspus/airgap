# All five final GIF loops passed visual inspection

The recordings use source commit `364d4d0d45873b244bc450d80169ce0ac461be5d`.
Capture finished on 25 December 2026 at 02:27:49 UTC. Chromium 161.0.8219.4 and
Playwright 1.66.1 ran the application at 1280×900. Every export keeps the
full raw duration at normal speed and does not omit a range.
The [manifest](../../demo/public-service/recordings.json) binds code, styles, source
archives, model report, raw videos and exports to their exact hashes.

The lab now shows the day of the last review of its records, 25 December 2026. It has
nine records and 29 cases. The host experiment ran again on the new records. The model
alone now passes 17 of 21 fact checks, and it passed 16 before.

An AI agent read 12 evenly spaced frames of each clip in a run at 02:17 UTC. For this last
run, a script compared all 898 frames with that run, and the agent read the frames that
changed. The agent did not find a blank frame, a broken layout or an error text. The
maintainer has not watched these clips yet.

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
| replay-pack.gif      | `dcbe78ecf2edcca1ec5c06e15f1c73ef609d15cda2c78dc1715e9e664597f134` |
| evidence-lab.gif     | `de94c9f085fb25aa2306ee0c5657fd17f417dbc3c34ef27b48d2c82187e38e04` |
| source-workbench.gif | `e4a1b6f4fe2d9584abb95b81cfb0576f2678df4bf706bcab20be3ef32d34822f` |
| model-controls.gif   | `0a306a4159f74ed24b9ae3688abfc0db88d7a3425ded3f43d434159348d4fd8c` |
| demo-kit.gif         | `b48bb0e280b4636d65f0c559c8614661b757de85c2f97e95bfad6a86d947424d` |

Raw videos, screenshots, downloads and loop-review frames stay in ignored run
directories. The [guide](../../docs/public-service-showcase.md) explains how to
create them. This review approves only the released hashes above. Separate
reproduction media keep their unreviewed flags.
