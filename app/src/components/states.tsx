import { Button } from "@/components/ui/button";

/**
 * The three states every data view must render (SRS §6.4, acceptance criterion 9, R-27).
 * Each one names the cause and the single next action rather than saying "No data".
 */
export function Loading({ what }: { what: string }) {
  return (
    <p className="px-6 py-8 text-muted-foreground" role="status">
      {what}
    </p>
  );
}

export function Empty({ title, next, action }: { title: string; next: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="space-y-2 px-6 py-10 text-center" role="status">
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground">{next}</p>
      {action && (
        <Button onClick={action.onClick} className="mt-2 min-h-11">
          {action.label}
        </Button>
      )}
    </div>
  );
}

export function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="space-y-3 px-6 py-8 text-center" role="alert">
      <p className="font-medium">{message}</p>
      <p className="text-sm text-muted-foreground">If it keeps happening, tell IT Personnel and quote this screen.</p>
      <Button variant="outline" onClick={onRetry} className="min-h-11">
        Try again
      </Button>
    </div>
  );
}
