import { Navigate, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { createUserSchema } from "@groot/core/auth/auth.schema";
import { Button } from "@groot/ui/button";
import { Form, FormField } from "@groot/ui/form";
import { Input } from "@groot/ui/input";
import { LoadingSpinner } from "@groot/ui/loading-spinner";
import { ApiError } from "@groot/shell/lib/api";
import { useShellConfig } from "@groot/shell/lib/shell-config";
import { useSetupStatus } from "@groot/shell/hooks/useSetupStatus";
import { loginErrorDescription, useAuthStore } from "@groot/shell/store/auth";
import { AuthBrand, AuthColumn } from "./Login";

const setupSchema = createUserSchema
  .extend({
    name: z.string(),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
type SetupValues = z.infer<typeof setupSchema>;

export function Setup() {
  const needsSetup = useSetupStatus();
  const setup = useAuthStore((state) => state.setup);
  const navigate = useNavigate();
  const { icon: BrandMark, label: brandLabel } = useShellConfig().brand;

  if (needsSetup === undefined) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <LoadingSpinner size="md" />
      </div>
    );
  }
  if (!needsSetup) return <Navigate to="/login" replace />;

  const onSubmit = async ({ name, email, password }: SetupValues) => {
    try {
      await setup({ email, password, name: name.trim() || undefined });
      toast.success("Account created", { description: `Signed in as ${email}.` });
      await navigate("/", { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        toast.error("Setup already complete", { description: "Sign in with an existing account." });
        await navigate("/login", { replace: true });
        return;
      }
      toast.error("Setup Failed", {
        description: loginErrorDescription(error, "Could not create the account"),
      });
    }
  };

  return (
    <AuthColumn>
      <AuthBrand icon={BrandMark} label={brandLabel} />
      <h1 className="text-xl font-medium">Create your account</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        No users exist yet. The account you create here signs you in, and this page closes once it
        exists.
      </p>

      <Form
        schema={setupSchema}
        defaultValues={{ name: "", email: "", password: "", confirmPassword: "" }}
        onSubmit={onSubmit}
        className="mt-6 space-y-5"
      >
        <FormField name="name" label="Name (optional)">
          <Input autoComplete="name" placeholder="Ada Lovelace" />
        </FormField>
        <FormField name="email" label="Email">
          <Input type="email" autoComplete="username" placeholder="you@example.com" />
        </FormField>
        <FormField name="password" label="Password">
          <Input type="password" autoComplete="new-password" placeholder="••••••••" />
        </FormField>
        <FormField name="confirmPassword" label="Confirm password">
          <Input type="password" autoComplete="new-password" placeholder="••••••••" />
        </FormField>
        <Button type="submit" className="w-full">
          Create account
        </Button>
      </Form>
    </AuthColumn>
  );
}
