import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "@groot/shell/store/auth";

export function useSignOut(): () => void {
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  return useCallback(() => {
    void logout();
    navigate("/login");
  }, [logout, navigate]);
}
