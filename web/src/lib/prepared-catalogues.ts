/**
 * Course lists the Ardoise team has prepared for a university (in web/data/catalogues/<slug>.csv,
 * in the import file's format). The console offers to load one in a click.
 */
export const PREPARED_CATALOGUES: Record<string, { courses: number; source: string }> = {
  uba: { courses: 6999, source: "UBa online learning (Moodle), November 2026" },
};
