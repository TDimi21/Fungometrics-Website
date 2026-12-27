# FMTRX pitching drill picker

The nine pitching sections use the bundled `fmtrxDrillCatalog.json`, generated from the supplied FMTRX-Database-Kit. Catalog entries 1–250 retain their `yard-library-NNN` identifiers. All 286 primary and secondary placements and their assignment text match the kit's SQLite `section_picker` view.

The Throwing, Mound Work and Recovery sections additionally expose 13 distinct choices from `card_steps.csv` that are not already represented in those sections. These have `yard-card-section-position` identifiers. Shoulder Tube uses the catalog's Shoulder Tube Oscillations entry. Nothing is automatically added to a workout.

Picker counts in section order: 37, 33, 16, 106, 32, 56, 9, 4, 6.

Pitching selection uses exact placement membership, including when searching. Hitting shares the exact Stretch and Mobility, Movement and Med Ball libraries. All Exercises cannot bypass these shared placements; it remains available in other hitting sections and workout types. Existing saved exercises remain intact. Legacy pitching section names resolve to their corresponding mapped sections. Scoring sessions remain separate selectable actions.

Catalog IDs identify bundled reference entries, not production custom-drill records. Assignment snapshots preserve these IDs, equipment, source metadata and the selected placement's prescription. Candidate database links are not treated as confirmed matches. This change does not publish custom drills or modify a remote database.

Regenerate both application copies from the kit:

```sh
python3 scripts/import-fmtrx-library.py /path/to/FMTRX-Database-Kit src/features/training /path/to/fungoweb/resources/js/features/training
```

Checks: catalog placement comparison against SQLite; picker membership, secondary prescriptions, baseball equipment, saved identity and search isolation tests in both clients; app selection/save flow; web production build.

Hitting section order: Stretch and Mobility, Movement, Med Ball, Bat Speed, Tee Work, Front Toss, Machine Work, Hitting Session. Machine Work filters the existing hitting library for machine drills.
