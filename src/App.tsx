import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { PersonnelProvider } from "./data/personnel";
import { GoogleDriveProvider } from "./lib/googleDriveContext";
import { StoreProvider } from "./data/store";
import { WorkReportsProvider } from "./data/workReports";
import { AttendanceProvider } from "./data/attendance";
import { SessionsProvider } from "./data/sessions";
import { AppLayout } from "./components/layout/AppLayout";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { ProjectList } from "./pages/ProjectList";
import { ProjectDetail } from "./pages/ProjectDetail";
import { CustomerList } from "./pages/CustomerList";
import { CustomerDetail } from "./pages/CustomerDetail";
import { ContactsPage } from "./pages/ContactsPage";
import { ContactDetail } from "./pages/ContactDetail";
import { SuppliersPage } from "./pages/SuppliersPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { PersonnelPage } from "./pages/PersonnelPage";
import { MyTasksPage } from "./pages/MyTasksPage";
import { StampelklockaPage } from "./pages/StampelklockaPage";
import { LoneunderlagPage } from "./pages/LoneunderlagPage";
import { PayrollSettingsPage } from "./pages/PayrollSettingsPage";
import { ActivitySettingsPage } from "./pages/ActivitySettingsPage";
import { ImportPage } from "./pages/ImportPage";
import { OrderImportPage } from "./pages/OrderImportPage";
import { ProjectPrint } from "./pages/ProjectPrint";
import { CustomerPortalPage } from "./pages/CustomerPortalPage";
import { CarrierPortalPage } from "./pages/CarrierPortalPage";
import { FreightCalculatorSettingsPage } from "./pages/FreightCalculatorSettingsPage";
import { FreightCalculatorPage } from "./pages/FreightCalculatorPage";
import { CraneCalculatorPage } from "./pages/CraneCalculatorPage";
import { ContactSubmissionsPage } from "./pages/ContactSubmissionsPage";
import { SetPasswordPage } from "./pages/SetPasswordPage";
import { DocumentViewerPage } from "./pages/DocumentViewerPage";

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) {
    return <div className="flex h-screen items-center justify-center text-slate-400">Laddar...</div>;
  }
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return children;
}

function RequireAdmin({ children }: { children: React.ReactElement }) {
  const { currentProfile } = useAuth();
  if (currentProfile?.role !== "admin") {
    return (
      <div className="py-20 text-center text-slate-500">
        Du har inte behörighet att se den här sidan.
      </div>
    );
  }
  return children;
}

function RequireInternal({ children }: { children: React.ReactElement }) {
  const { accountType } = useAuth();
  if (accountType === "customer") return <Navigate to="/kundportal" replace />;
  if (accountType === "carrier") return <Navigate to="/transportor" replace />;
  return children;
}

function RequireCarrier({ children }: { children: React.ReactElement }) {
  const { accountType } = useAuth();
  if (accountType !== "carrier") return <Navigate to="/" replace />;
  return children;
}

function RequireCustomer({ children }: { children: React.ReactElement }) {
  const { accountType } = useAuth();
  if (accountType === "carrier") return <Navigate to="/transportor" replace />;
  if (accountType !== "customer") return <Navigate to="/" replace />;
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/set-password" element={<SetPasswordPage />} />
      <Route path="/transportor" element={<RequireAuth><RequireCarrier><CarrierPortalPage /></RequireCarrier></RequireAuth>} />
      <Route
        element={
          <RequireAuth>
            <GoogleDriveProvider>
              <StoreProvider>
                  <WorkReportsProvider>
                    <AttendanceProvider>
                      <SessionsProvider>
                        <Outlet />
                      </SessionsProvider>
                    </AttendanceProvider>
                  </WorkReportsProvider>
              </StoreProvider>
            </GoogleDriveProvider>
          </RequireAuth>
        }
      >
        <Route path="/kundportal" element={<RequireCustomer><CustomerPortalPage /></RequireCustomer>} />
        <Route path="/dokument/oppna/:fileId" element={<DocumentViewerPage />} />
        <Route element={<RequireInternal><AppLayout /></RequireInternal>}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/mina-uppgifter" element={<MyTasksPage />} />
          <Route path="/tid" element={<Navigate to="/stampelklocka" replace />} />
          <Route path="/stampelklocka" element={<StampelklockaPage />} />
          <Route path="/loneunderlag" element={<LoneunderlagPage />} />
          <Route path="/installningar/lon" element={<PayrollSettingsPage />} />
          <Route path="/projekt" element={<ProjectList />} />
          <Route path="/projekt/:id" element={<ProjectDetail />} />
          <Route path="/kunder" element={<CustomerList />} />
          <Route path="/kunder/:id" element={<CustomerDetail />} />
          <Route path="/kontakter" element={<ContactsPage />} />
          <Route path="/kontakter/:id" element={<ContactDetail />} />
          <Route path="/leverantorer" element={<SuppliersPage />} />
          <Route path="/dokument" element={<DocumentsPage />} />
          <Route path="/forfragningar" element={<ContactSubmissionsPage />} />
          <Route path="/importera" element={<ImportPage />} />
          <Route path="/importera-order" element={<OrderImportPage />} />
          <Route path="/personal" element={<RequireAdmin><PersonnelPage /></RequireAdmin>} />
          <Route path="/raknesnurra" element={<FreightCalculatorPage />} />
          <Route path="/krankalkylator" element={<CraneCalculatorPage />} />
          <Route path="/installningar" element={<RequireAdmin><SettingsPage /></RequireAdmin>} />
          <Route path="/installningar/aktiviteter" element={<RequireAdmin><ActivitySettingsPage /></RequireAdmin>} />
          <Route path="/installningar/raknesnurra" element={<RequireAdmin><FreightCalculatorSettingsPage /></RequireAdmin>} />
        </Route>
        <Route path="/projekt/:id/skriv-ut" element={<RequireInternal><ProjectPrint /></RequireInternal>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <BrowserRouter>
      <PersonnelProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </PersonnelProvider>
    </BrowserRouter>
  );
}

export default App;
