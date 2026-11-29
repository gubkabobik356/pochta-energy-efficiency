import { useEffect } from "react";

import { Layout } from "./components/Layout";
import { LoadingSpinner } from "./components/StateBlocks";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { DashboardPage } from "./pages/DashboardPage";
import { OfficeDetailPage } from "./pages/OfficeDetailPage";
import { OfficesPage } from "./pages/OfficesPage";
import { ReadingsPage } from "./pages/ReadingsPage";
import { ReferencesPage } from "./pages/ReferencesPage";
import { RussiaMapPage } from "./pages/RussiaMapPage";
import { TicketsPage } from "./pages/TicketsPage";
import { matchOfficeDetailId, RouterProvider, useRouter } from "./router";

function AppRoutes() {
  const { pathname, navigate } = useRouter();
  const { currentUser, loading, defaultRoute, isPathAllowed } = useAuth();

  const allowed = isPathAllowed(pathname);

  useEffect(() => {
    if (!loading && currentUser && !allowed) {
      navigate(defaultRoute, { replace: true });
    }
  }, [loading, currentUser, allowed, defaultRoute, navigate]);

  if (!loading && currentUser && !allowed) {
    return <LoadingSpinner label="Переход в доступный раздел..." />;
  }

  const officeId = matchOfficeDetailId(pathname);

  if (officeId !== null) {
    return <OfficeDetailPage officeId={officeId} />;
  }
  if (pathname === "/map" || pathname.startsWith("/map/")) {
    return <RussiaMapPage />;
  }
  if (pathname === "/offices" || pathname === "/offices/") {
    return <OfficesPage />;
  }
  if (pathname.startsWith("/readings")) {
    return <ReadingsPage />;
  }
  if (pathname.startsWith("/tickets")) {
    return <TicketsPage />;
  }
  if (pathname.startsWith("/references")) {
    return <ReferencesPage />;
  }
  return <DashboardPage />;
}

export function App() {
  return (
    <RouterProvider>
      <ToastProvider>
        <AuthProvider>
          <Layout>
            <AppRoutes />
          </Layout>
        </AuthProvider>
      </ToastProvider>
    </RouterProvider>
  );
}

export default App;
