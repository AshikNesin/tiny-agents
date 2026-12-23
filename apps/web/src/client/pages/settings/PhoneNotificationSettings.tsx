import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Skeleton } from "@groot/ui/loading-skeleton";
import { useConfirm } from "@groot/ui/primitives";
import type { PushDevice } from "../../../shared/api/push";
import { pushSubscriptionLabels } from "../../../shared/machines/push-subscription";
import { MachineStatusBadge } from "../../components/MachineStatusBadge";
import { errorMessage } from "../../lib/errors";
import { usePushDeviceMutations, usePushDevices } from "../../queries/push";

const via = (device: PushDevice) =>
  device.distributor === "fcm"
    ? "Google (FCM)"
    : device.distributor === "browser"
      ? "Browser"
      : device.host;

export function PhoneNotificationSettings() {
  const list = usePushDevices();
  const { test: testDevice, remove: removeDevice } = usePushDeviceMutations();
  const devices = list.latest;
  const loadError = list.loadError;
  const [busy, setBusy] = useState<string | null>(null);
  const confirm = useConfirm();

  useEffect(() => {
    if (loadError) toast.error(loadError);
  }, [loadError]);

  const test = async (device: PushDevice) => {
    setBusy(device.id);
    try {
      const result = await testDevice.mutateAsync(device.id);
      if (result.ok) toast.success(`Test sent to ${device.label || "the phone"}`);
      else toast.error("The test didn't go through", { description: result.reason });
      await list.refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to send a test"));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (device: PushDevice) => {
    const ok = await confirm({
      title: `Stop notifications to ${device.label || "this phone"}?`,
      description: "The phone stops getting notifications until the app registers it again.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    try {
      await removeDevice.mutateAsync(device.id);
      await list.refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to remove the phone"));
    }
  };

  if (!devices) {
    return loadError ? null : (
      <Skeleton role="status" aria-label="Loading phones" className="h-5 w-72 max-w-full" />
    );
  }
  if (devices.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No phones yet. Install the Android app and sign in.
      </p>
    );
  }
  return (
    <ul className="divide-border divide-y">
      {devices.map((device) => (
        <li key={device.id} className="flex flex-wrap items-center gap-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{device.label || "Phone"}</span>
              <MachineStatusBadge status={device.status} labels={pushSubscriptionLabels} />
            </div>
            <p className="text-muted-foreground text-xs">
              Via {via(device)}
              {device.appVersion ? ` · app ${device.appVersion}` : ""}
              {device.lastSuccessAt
                ? ` · last delivered ${new Date(device.lastSuccessAt).toLocaleString()}`
                : " · nothing delivered yet"}
              {device.status !== "active" && device.lastError ? ` · ${device.lastError}` : ""}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={busy === device.id || device.status === "revoked"}
            onClick={() => void test(device)}
          >
            Send test
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            className="text-muted-foreground hover:text-destructive"
            aria-label={`Remove ${device.label || "phone"}`}
            onClick={() => void remove(device)}
          >
            <Trash2 />
          </Button>
        </li>
      ))}
    </ul>
  );
}
