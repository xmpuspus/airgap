# All five final GIF loops passed visual inspection

The recordings use source commit `9458eabfd00caf01000545ad4b0a480a86adc356`.
Capture finished on 25 December 2026 at 01:49:15 UTC. Chromium 161.0.8219.4 and
Playwright 1.66.1 ran the application at 1280×900. Every export keeps the
full raw duration at normal speed and does not omit a range.
The [manifest](../../demo/public-service/recordings.json) binds code, styles, source
archives, model report, raw videos and exports to their exact hashes.

The lab now shows the day of the last review of its records, 25 December 2026. It has
nine records and 29 cases. The host experiment ran again on the new records, and each
lane has the same count of passed fact checks as before. An AI agent read 12 evenly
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
| replay-pack.gif      | `4e6a16bd83ce700f88f9e5f21b0af6300999e0fc9d470ae7a164c3aae3ffa971` |
| evidence-lab.gif     | `d21b06371626227ee9f3566e7252ca4ea4960210cf42431e803b7f2aea1f963b` |
| source-workbench.gif | `3f913e93038ef132d5b1c93dd541167c8fb7d61789649371c15e7fe14ada735e` |
| model-controls.gif   | `c86ab045f377b226cf4abba1a449dceefadd1891aaf391edae4ffc89f923fa79` |
| demo-kit.gif         | `e70f7a34d17226356bc548b454e4ae6c0cfa0341b80b7533f2afda28909337b8` |

Raw videos, screenshots, downloads and loop-review frames stay in ignored run
directories. The [guide](../../docs/public-service-showcase.md) explains how to
create them. This review approves only the released hashes above. Separate
reproduction media keep their unreviewed flags.
