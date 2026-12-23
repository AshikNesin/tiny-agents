import { describe, expect, it } from "vite-plus/test";
import { signatureProblem } from "../../../../apps/web/src/core-plugins/routines/server/routines.signature";

const vector = {
  secret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
  id: "msg_p5jXN8AQM9LWM0D4loKWxJek",
  timestamp: "1614265330",
  body: new TextEncoder().encode('{"test": 2432232314}'),
  signature: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
};

describe("Standard Webhooks signature check", () => {
  it("accepts the reference libraries' test vector", () => {
    expect(signatureProblem({ ...vector, now: new Date(1614265330_000) })).toBeUndefined();
  });

  it("refuses the vector with a changed body, id or timestamp", () => {
    const now = new Date(1614265330_000);
    const changedBody = new TextEncoder().encode('{"test": 2432232315}');
    expect(signatureProblem({ ...vector, body: changedBody, now })).toBe(
      "webhook-signature does not match this routine's signing secret",
    );
    expect(signatureProblem({ ...vector, id: "msg_other", now })).toBe(
      "webhook-signature does not match this routine's signing secret",
    );
    expect(signatureProblem({ ...vector, timestamp: "1614265331", now })).toBe(
      "webhook-signature does not match this routine's signing secret",
    );
  });

  it("allows 5 minutes of skew either way, and no more", () => {
    expect(signatureProblem({ ...vector, now: new Date(1614265630_000) })).toBeUndefined();
    expect(signatureProblem({ ...vector, now: new Date(1614265030_000) })).toBeUndefined();
    expect(signatureProblem({ ...vector, now: new Date(1614265631_000) })).toBe(
      "webhook-timestamp is more than 5 minutes from the server's clock",
    );
    expect(signatureProblem({ ...vector, now: new Date(1614265029_000) })).toBe(
      "webhook-timestamp is more than 5 minutes from the server's clock",
    );
  });
});
