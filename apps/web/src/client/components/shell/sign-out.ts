import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuthStore } from "@groot/shell/store/auth";

export function useSignOut(): () => void {
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  return useCallback(() => {
    void logout();
    toast.success("Signed out", { description: "You have been logged out safely." });
    navigate("/login");
  }, [logout, navigate]);
}
