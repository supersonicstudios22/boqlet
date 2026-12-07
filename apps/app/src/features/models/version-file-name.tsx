/**
 * A version's file name in a table cell (BUG-060): a name may be 255 characters, so it is cut to the
 * column with the full name on hover, as the version's note under it is. Unbounded, one long name pushed
 * every other column of the versions table out of view.
 */
export function VersionFileName({ name, testId }: { name: string; testId?: string }) {
  return (
    <span className="block max-w-md truncate" title={name} data-testid={testId}>
      {name}
    </span>
  );
}
