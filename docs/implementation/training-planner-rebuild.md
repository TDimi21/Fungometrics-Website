# FMTRX training planner — implementation and review

Implemented locally on `main` in the web repository. Nothing pushed or deployed. No production migrations, seeders, or content imports were run.

## Approved reference

Reference supplied: `/Users/tomdimitroff/Downloads/FMTRX-Training-Planner.html`.

The native Vue implementation follows the reference layout with the website’s shared dark/light theme, navy hero, red primary actions, theme-aware cards, compact exercise rows, numbered section navigation, responsive section grids, and accessible drill/prescription dialogs. The supplied Inter fonts are local assets with their SIL OFL license. Existing application navigation, authentication, team selection, APIs and records remain in use; the prototype is not embedded.

## Included workflows

- Today's Training: real assignment totals, progress, dates, team selection, player results, four training category entry points and secondary planner tools.
- Pitching, Hitting and Workout: nine optional sections, database search, All Exercises, ordered sections/exercises, restore/remove, instructional video links, saved/custom/template/recent library views, duplicate, import independent routines, edit, preview, save and Save & Assign.
- Weighted balls: all 12 equipment choices from the reference, kit filters, multiple weights, sets/reps per weight, target speeds, editable custom weights and total throws. Removing weights also removes their generated prescription text.
- Medicine balls: database-backed tier/family/goal filters, per-side reps, rep ranges, weight/unit, rest, effort, objective, target speed and min/max throwing volume.
- Team Practice: existing planner, station timelines, player groups, equipment, schedules, saved-plan editing/duplication, printing and roster controls retained. Added matching website-theme presentation, framework sections, routine import/edit independent of originals, player preview and assignment handoff.
- Assignments: entire team, existing group, individual/multiple players, dates, weekday recurrence, instructions and review. Existing identifiers/retry behavior preserve independent per-date progress. Player web view exposes category, video, load/rest/circuit instructions, and repeated section types.

## Scoring and current permissions

- Regular Bullpen, Long Toss, Weighted Balls, Batting, Cage and Exit Velocity use their existing registered scoring flows.
- Pitch Design uses the existing regular bullpen scorer with coach-defined focus, pitch types and planned count. There is no separate Pitch Design engine in this web codebase.
- Scripted Bullpen can be configured using the existing pitch-sequence editor and saved in a workout. The library's **Start Scripted Bullpen** link opens the existing coach setup, retrieves the saved sequence through the authorized template API, and creates through the existing training endpoint. The original template is not changed.
- Current access rules make Scripted Bullpen and Live AB coach-controlled. Scripted workouts are blocked from player assignment on both client and backend. Live AB continues through coach Sessions. Permissions were not broadened to simulate an unsupported player workflow.

## Reference content reconciliation

The supplied pitching reference contains nine Arm Path sections, 26 medicine-ball entries, 43 Tread entries and 12 equipment choices. Repeated exercise names are consolidated for matching. No hitting, strength, or team-practice prototype exercise lists are imported.

`database/data/training-planner-pitching-reference.json` contains the extracted pitching data and source SHA-256. `scripts/training/extract-reference.cjs` reproduces the data extraction and frontend taxonomy annotations. The frontend only annotates actual records returned by authorized database APIs; it never inserts missing reference drills into search results as fake records.

Read-only reconciliation of the connected database found **5 matching names and 136 missing names**. See [the concrete review list](pitching-reference-review.txt).

`php artisan fmtrx:reconcile-pitching-reference` only reports. An explicit `--apply` operation is prepared but has **not** been run against the connected database. It:

- Reuses matched public exercise IDs without changing those records or their videos.
- Stops on ambiguous/private/archived name matches rather than duplicating or exposing them.
- Adds only missing pitching records with stable identifiers.
- Creates the Arm Path premade only when no public Arm Path master already exists.
- Preserves an existing video when building the reference routine.
- Runs transactionally and is repeatable; tests verify a second run creates no duplicates.

Missing reference drills and the new Arm Path premade will not appear in the real library until the reviewed import is applied in the intended environment. No schema migration is required.

## Files and connections

Main UI: `TodayTraining.vue`, `AssignSomething.vue`, `PlayerToday.vue`, existing `WorkoutLibrary.vue`, `PracticePlanner.vue`, `CreateBattingBullpen.vue`, and player preview/actuals components. New shared components live in `resources/js/components/training/`; reusable functions and reference taxonomy live in `resources/js/features/training/`.

Backend: existing `WorkoutTemplateService`, drill library pagination, player assignment restrictions, and existing session/progress permission handling. New `PitchingReferenceCatalog` service and `ReconcilePitchingReference` command handle the reviewed content import.

Reused APIs: `coach/drills`, `coach/drills/library`, `coach/workout-templates`, `coach/practice-plans`, `coach/daily-plans`, `coach/planner/day`, team rosters/groups, player progress/results, and existing training/scoring endpoints.

Reused models: PlannerCustomDrill, WorkoutTemplate/Section/Exercise, PracticePlan, DailyPlan/Assignment/Progress, Practice and existing team memberships. No replacement exercise database, placeholder seeds, or new scoring engine.

## Validation and limits

- Full frontend suite: **90 files, 582 tests passed**.
- Focused backend suite: **44 tests, 664 assertions passed**, including reference import repeatability/privacy, source-video preservation, saved assignment snapshots, scoring round trips, scripted permission enforcement and existing scripted scorer tests.
- Production Vite build passed. Existing circular-chunk/chunk-size warnings remain. Public font URLs resolve at runtime; the font files are included.
- Local browser fixture checks exercised the actual Vue builder at 1440px and 390px: selecting existing records, weighted prescriptions, medicine-ball per-side volume, save output, and no horizontal overflow or page errors. The dashboard checks also opened all four categories and assigned one workout to two players across two dates through the review screen. These checks use isolated test records and do not authenticate against production.
- Backend tests use the repository's guarded test database; imported content in those tests is isolated test data.
- External video playback and physical-device/mobile-app validation remain unverified. Existing video URLs are retained; supplied reference links are not represented as independently verified.
- Team Practice retains station/group metadata, but assigned players receive the complete practice; no new station-level visibility policy was introduced.
- Importing missing pitching content and release to production remain review steps. Nothing has been pushed or deployed.

## Local visual previews

- [Desktop dashboard](previews/dashboard-desktop.png)
- [Phone category selection](previews/categories-mobile.png)
- [Phone workout builder](previews/builder-mobile.png)
- [Phone Team Practice](previews/practice-mobile.png)

## Website color alignment

The dashboard, category selection, libraries, builders, dialogs and Team Practice now use the website’s shared background, surface, text and border tokens. Dark mode uses navy surfaces and bright red actions; light mode follows the existing website palette. Equipment ball colors and status distinctions remain meaningful. Local fixture browser checks passed for desktop and phone layouts in both modes, including assignment and weighted-ball editing. The production build passed; no application logic or database changes were needed for this color update.

## Planner modal workflow

All four training categories and the assignment steps now open in a shared desktop modal over Today's Training, with a full-screen phone layout. The dashboard remains mounted behind the dialog. The modal has a persistent close control, focus trapping, background scroll locking, a close confirmation while editing, and returns keyboard focus to the opening control. Drill, prescription, practice roster, equipment and location dialogs participate in the nested dialog stack. Existing practice printing still uses its separate print sheet.

Validation: 582 frontend tests and the production build passed. Local fixture browser checks covered all categories, nested workout and practice dialogs, keep-editing/close behavior, keyboard focus restoration, and assignments for two athletes across two dates. No backend changes are part of the modal update.

- [Desktop builder modal](previews/planner-modal-desktop.png)
- [Phone practice modal](previews/practice-modal-mobile.png)
