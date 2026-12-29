export function holdScreenAwake(): () => void {
  let sentinel: WakeLockSentinel | null = null;
  let released = false;

  const acquire = async () => {
    if (released || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
    try {
      const next = await navigator.wakeLock.request("screen");
      if (released) await next.release();
      else sentinel = next;
    } catch (error) {
      console.debug("The screen may turn off during this call", error);
    }
  };
  const onVisibility = () => void acquire();

  document.addEventListener("visibilitychange", onVisibility);
  void acquire();

  return () => {
    released = true;
    document.removeEventListener("visibilitychange", onVisibility);
    void sentinel?.release().catch((error: unknown) => {
      console.debug("Could not release the screen wake lock", error);
    });
    sentinel = null;
  };
}
