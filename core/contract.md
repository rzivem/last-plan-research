# LocalAnalysisProvider v1

The request is a JSON object. The caller passes cancellation and progress separately. No network, persistence or engine search is performed. Each run has an independent cache. Retrying means submitting the same input again. Batch results follow input order and stop after cancellation.

| Field | Meaning |
| --- | --- |
| schema, kind | 1 and either before or review |
| fen | Canonical six-field chess.js FEN for the position before the decision |
| history | null or {startFen, moves} with legal UCI prefix excluding this decision. Repetition can be unknown for incomplete prefixes. |
| candidates | Distinct legal UCI moves in caller order, independent of engine coverage |
| panel | null or one complete or partial search iteration, with source, engine version, limits, perspective, depth, depths, mpv, best, engineBest and optional searchmoves |
| played, continuation | Review only. The actual legal move and ordered actual replies, never a hypothetical engine PV. |

Panel perspective must be turn. Each mpv entry is [uci, signed score]. limits.multiPV is required. Optional depth, nodes and milliseconds are positive integers. A restricted search remains restricted even when complete. Do not invent missing per-line depths or engineBest. Omit the unverified panel and retain the original game separately. A conflicting panel is rejected. Scores from the bot's separate 10000 mate scale are not valid input.

The response identifies the schema, algorithm and calibration separately. Null calibration means no calibration applied. Before and after facts use zero-based half-move indices from the FEN. SEE is in pawn units for the mover. Unknown SEE is null. Panel scores are White-relative cp or mateWinner and mateMoves, including zero moves. The internal signed mate encoding is ±(100000 − 100 × distance). Candidate material deltas are signed independently per color.

A partial result lists unavailable inputs. A cancelled result may contain a prefix of candidates. A review adds neutral events for the actual move using the available history, panel and continuation. It does not reconstruct missing grades, book data or clock flags. This diagnostic object includes history and engine evidence. It is neither the public comment nor the game backup. Consumers must select the fields appropriate to their audience. Existing exports and fallback paths are unchanged.
