import { useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { LoadingSpinner } from "@groot/ui/loading-spinner";
import { Form, FormField } from "@groot/ui/form";
import { loginErrorDescription, useAuthStore } from "@groot/shell/store/auth";
import { useShellConfig } from "@groot/shell/lib/shell-config";
import { useSetupStatus } from "@groot/shell/hooks/useSetupStatus";
import type { z } from "zod";
import { loginSchema } from "@groot/core/auth/auth.schema";
import { toast } from "sonner";
import type { LucideIcon } from "lucide-react";

const isDev = import.meta.env.DEV;

const DEMO_CREDENTIALS = { email: "demo@example.com", password: "demo@example.com" }; // gitleaks:allow

type LoginValues = z.infer<typeof loginSchema>;

export { loginErrorDescription };

export function returnPath(state: unknown): string {
  const from = (state as { from?: { pathname?: unknown; search?: unknown; hash?: unknown } })?.from;
  if (!from || typeof from.pathname !== "string" || !from.pathname.startsWith("/")) return "/";
  if (from.pathname.startsWith("//") || from.pathname === "/login") return "/";
  const search = typeof from.search === "string" ? from.search : "";
  const hash = typeof from.hash === "string" ? from.hash : "";
  return `${from.pathname}${search}${hash}`;
}

type SignInMethod = "password" | "passkey";

type SignInState = { status: "idle" } | { status: "running"; method: SignInMethod };

const SIGN_IN_FAILURE: Record<SignInMethod, { title: string; fallback: string }> = {
  password: { title: "Login Failed", fallback: "Invalid credentials" },
  passkey: { title: "Passkey Sign-In Failed", fallback: "Passkey authentication failed" },
};

export function Login() {
  const login = useAuthStore((state) => state.login);
  const loginWithPasskey = useAuthStore((state) => state.loginWithPasskey);
  const navigate = useNavigate();
  const location = useLocation();
  const destination = returnPath(location.state);
  const { icon: BrandMark, label: brandLabel } = useShellConfig().brand;
  const needsSetup = useSetupStatus();

  const [signIn, setSignIn] = useState<SignInState>({ status: "idle" });

  const running = useRef(false);

  const runSignIn = async (method: SignInMethod, attempt: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setSignIn({ status: "running", method });
    try {
      await attempt();
      await navigate(destination, { replace: true });
    } catch (error) {
      const { title, fallback } = SIGN_IN_FAILURE[method];
      toast.error(title, { description: loginErrorDescription(error, fallback) });
    } finally {
      running.current = false;
      setSignIn({ status: "idle" });
    }
  };

  const onSubmit = (values: LoginValues) =>
    runSignIn("password", () => login(values.email, values.password));
  const handlePasskeyLogin = () => runSignIn("passkey", loginWithPasskey);
  const busyWith = signIn.status === "running" ? signIn.method : null;

  if (needsSetup === undefined) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <LoadingSpinner size="md" />
      </div>
    );
  }
  if (needsSetup) return <Navigate to="/setup" replace />;

  return (
    <AuthColumn>
      <AuthBrand icon={BrandMark} label={brandLabel} />
      <h1 className="text-xl font-medium">Welcome back</h1>

      <Form
        schema={loginSchema}
        defaultValues={isDev ? DEMO_CREDENTIALS : { email: "", password: "" }}
        onSubmit={onSubmit}
        className="mt-6 space-y-5"
      >
        <FormField name="email" label="Email">
          <Input type="email" autoComplete="username" placeholder="you@example.com" />
        </FormField>
        <FormField name="password" label="Password">
          <Input type="password" autoComplete="current-password" placeholder="••••••••" />
        </FormField>
        <Button
          type="submit"
          className="w-full"
          disabled={busyWith !== null}
          aria-busy={busyWith === "password"}
        >
          {busyWith === "password" ? "Signing in…" : "Sign in"}
        </Button>
      </Form>

      <Button
        type="button"
        variant="outline"
        className="mt-2 w-full"
        onClick={() => void handlePasskeyLogin()}
        disabled={busyWith !== null}
        aria-busy={busyWith === "passkey"}
      >
        {busyWith === "passkey" ? "Waiting for passkey…" : "Sign in with passkey"}
      </Button>

      {isDev && (
        <p className="mt-6 text-xs text-muted-foreground">
          Demo credentials: demo@example.com / demo@example.com
        </p>
      )}
    </AuthColumn>
  );
}

export function AuthColumn({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}

export function AuthBrand({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <div className="mb-8 flex items-center gap-2">
      <Icon className="size-5" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}
