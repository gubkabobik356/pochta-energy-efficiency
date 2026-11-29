import {
  createContext,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

interface RouterState {
  pathname: string;
  search: string;
}

interface RouterContextValue extends RouterState {
  navigate: (to: string, options?: { replace?: boolean }) => void;
  searchParams: URLSearchParams;
}

const RouterContext = createContext<RouterContextValue | null>(null);

function readWindowLocation(): RouterState {
  return {
    pathname: window.location.pathname || "/",
    search: window.location.search || "",
  };
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<RouterState>(readWindowLocation);

  useEffect(() => {
    const onPopState = () => setLocation(readWindowLocation());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback(
    (to: string, options?: { replace?: boolean }) => {
      const targetUrl = new URL(to, window.location.origin);
      const nextState: RouterState = {
        pathname: targetUrl.pathname || "/",
        search: targetUrl.search || "",
      };
      if (options?.replace) {
        window.history.replaceState(null, "", targetUrl.pathname + targetUrl.search);
      } else {
        window.history.pushState(null, "", targetUrl.pathname + targetUrl.search);
      }
      setLocation(nextState);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    []
  );

  const searchParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search]
  );

  const value = useMemo(
    () => ({ ...location, navigate, searchParams }),
    [location, navigate, searchParams]
  );

  return (
    <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
  );
}

export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) {
    throw new Error("useRouter must be used within RouterProvider");
  }
  return ctx;
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  to: string;
  children: ReactNode;
}

export function Link({ to, onClick, children, ...rest }: LinkProps) {
  const { navigate } = useRouter();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (onClick) onClick(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };

  return (
    <a href={to} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}

export function matchOfficeDetailId(pathname: string): number | null {
  const match = /^\/offices\/(\d+)\/?$/.exec(pathname);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}
