# Self-heal

tiny-agents reads its own errors, sorts them with a small model, and sends real
bugs to T3 Code. See **Settings → Self-heal**.

It is on once [T3 Code](../features/code.md) is connected, until you use its
switch. Pick its model in **Settings → Models → Self-heal**; a small one is
enough.

## What happens to an error

1. Warnings and errors are grouped by kind. Requests from scanners and
   signed-out pages are only counted.
2. At each check, the model sorts every new kind. A failed bot reply is checked
   within about two minutes.

   | Verdict    | What happens                                |
   | ---------- | ------------------------------------------- |
   | Expected   | Nothing.                                    |
   | Temporary  | It is looked at again after two hours.      |
   | Your setup | You get a notification with what to change. |
   | Bug        | It is sent to T3 Code.                      |
   | Not sure   | You get a notification and decide.          |

3. T3 Code fixes it. With **Merge small fixes** on, it merges them when CI is
   green; anything risky waits for you.
4. The new build is watched for a day. If the error returns, there is one more
   try, then it is yours.

You can overrule any verdict on the page. Your decisions teach the model.

Self-heal needs a build name to know that a fix is live (see
[Sentry source maps](sentry-source-maps.md)). It reads pull requests with `gh`
in the sandbox, as other coding work does.

The code is in `apps/web/src/core-plugins/self-heal/`; the decision is
[ADR 0119](../adr/0119-self-heal.md).
