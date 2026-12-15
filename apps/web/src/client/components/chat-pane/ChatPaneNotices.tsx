import { Link } from "react-router-dom";
import { modelStatus, useBotsStore } from "../../store/bots";

export function ModelWarning() {
  const status = useBotsStore(modelStatus);
  const loadModels = useBotsStore((s) => s.loadModels);
  if (status === "ready" || status === "checking") return null;
  if (status === "unchecked") {
    return (
      <p className="border-border text-destructive border-b px-4 py-2 text-center text-xs">
        Couldn't check the models.{" "}
        <button
          type="button"
          onClick={() => void loadModels()}
          className="underline underline-offset-4"
        >
          Try again
        </button>
      </p>
    );
  }
  return (
    <p className="border-border text-destructive border-b px-4 py-2 text-center text-xs">
      {status === "down" ? (
        <>No model can run right now. Check the accounts in </>
      ) : (
        <>No model is set up. Add one in </>
      )}
      <Link to="/settings/models" className="underline underline-offset-4">
        Settings → Models
      </Link>
      . Sending is disabled.
    </p>
  );
}

export function EditingBanner({ onCancel }: { onCancel: () => void }) {
  return (
    <div role="status" data-testid="editing-banner" className="px-4 pt-2">
      <p className="text-muted-foreground mx-auto flex w-full max-w-[46rem] items-center gap-2 px-1 text-xs">
        <span className="min-w-0 flex-1 truncate">
          <span className="text-foreground">Editing your last message</span> · sending goes back to
          before it
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="hover:text-foreground shrink-0 underline underline-offset-4"
        >
          Cancel
        </button>
      </p>
    </div>
  );
}
