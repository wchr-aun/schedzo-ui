import {getScheduledDateTimes} from "@/lib/scheduled-transfers/date-time";

// Announces when the chosen schedule runs, in UK time and the viewer's local time.
export function TransferTimePreview({
  className,
  datetime,
  id,
  label,
}: {
  className?: string;
  datetime: string | null;
  id?: string;
  label: string;
}) {
  const dates = datetime ? getScheduledDateTimes(datetime) : null;

  return (
    <output id={id} className={className} aria-live="polite">
      {datetime && dates ? (
        <>
          {label}: <time dateTime={datetime}>{dates.uk}</time>
          {dates.localMatchesUk ? null : <> ({dates.local})</>}
        </>
      ) : null}
    </output>
  );
}
