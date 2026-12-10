/**
 * A version's file name in a table cell (BUG-060): a name may be 255 characters, so it is cut to the
 * column with the full name on hover, as the version's note under it is. Unbounded, one long name pushed
 * every other column of the versions table out of view. `FILE_COLUMN` is the widest the File column's content
 * may be: narrower below `2xl`, where the table's other columns (status with its actions, used by, elements)
 * need the room beside the nav.
 */
export const FILE_COLUMN = "max-w-64 2xl:max-w-md";

export function VersionFileName({ name, testId }: { name: string; testId?: string }) {
  return (
    <span className={`block truncate ${FILE_COLUMN}`} title={name} data-testid={testId}>
      {name}
    </span>
  );
}
