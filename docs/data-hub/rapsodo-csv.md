# Rapsodo bullpen CSV import

Rapsodo uploads now accept CSV as well as XLSX. CSV support is based on the supplied December 30, 2026 bullpen export (34 columns). A sanitized 70-pitch fixture exercises inspection, approved mapping, persistence and report generation.

The normal team/player selection, column approval and duplicate-file protections still apply. CSV pitcher names are shown for confirmation; files containing multiple pitchers are rejected because this import flow assigns one roster player per session.

Explicit header units are mapped to the dictionary. Plate locations in inches convert to canonical feet. Induced vertical break stays separate from ordinary vertical break and has a labeled report chart. Missing `-` / `--` values are skipped, and timestamps preserve source local date/time without inventing a timezone. Unknown fields remain in the private source file and mapping preview; they need an approved mapping or an explicit ignore choice.

The additive `2027_01_01_120000_add_rapsodo_csv_aliases` migration registers CSV aliases and inch/foot conversions on existing installations. Existing aliases are preserved. Its rollback does not delete dictionary entries that imports may already reference. Apply it through the normal reviewed deployment process; this change does not deploy or import the supplied file.
