import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { FlashMessage } from "@/features/auth/context/use-auth";

interface FlashLocationState {
  flash?: FlashMessage;
}

/**
 * Read a one-time navigation flash message from React Router state and immediately clear
 * `location.state` so browser reloads do not replay stale banners.
 */
export function useRouteFlash(): [
  FlashMessage | null,
  React.Dispatch<React.SetStateAction<FlashMessage | null>>,
] {
  const location = useLocation();
  const navigate = useNavigate();
  const locationState = location.state as FlashLocationState | null;

  const [flash, setFlash] = useState<FlashMessage | null>(
    () => locationState?.flash ?? null
  );

  useEffect(() => {
    if (locationState?.flash) {
      setFlash(locationState.flash);
      navigate(`${location.pathname}${location.search}`, {
        replace: true,
        state: null,
      });
    }
  }, [location.pathname, location.search, locationState, navigate]);

  return [flash, setFlash];
}
