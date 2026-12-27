import { AppShell } from "./components/AppShell.jsx";
import { LoadingState } from "./components/EmptyState.jsx";
import { AuthProvider, useAuth } from "./lib/auth.jsx";
import { matchRoute, useLocationPath } from "./lib/router.js";
import { CustomerDetailPage } from "./pages/CustomerDetailPage.jsx";
import { CustomerFormPage } from "./pages/CustomerFormPage.jsx";
import { CustomersPage } from "./pages/CustomersPage.jsx";
import { LoginPage } from "./pages/LoginPage.jsx";
import { RequestCreatePage } from "./pages/RequestCreatePage.jsx";
import { RequestDetailPage } from "./pages/RequestDetailPage.jsx";
import { RequestsPage } from "./pages/RequestsPage.jsx";
import { UnauthorizedPage } from "./pages/UnauthorizedPage.jsx";

function RouterView() {
  const { isAuthenticated, initializing, staff } = useAuth();
  const { path, navigate } = useLocationPath();

  if (initializing) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <LoadingState label="Verifying session..." />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage navigate={navigate} />;
  }

  const role = staff?.role;
  const canManageCustomers = role === "INTAKE" || role === "COORDINATOR";
  const canCreateRequest = role === "INTAKE";

  let title;
  let content;

  const customerMatch = matchRoute("/customers/:id", path);
  const requestMatch = matchRoute("/requests/:id", path);

  if (path === "/login" || path === "/") {
    title = role === "COORDINATOR" ? "Service Queue" : role === "TECHNICIAN" ? "My Assigned Work" : "Service Requests";
    content = <RequestsPage navigate={navigate} />;
  } else if (path === "/requests/new") {
    title = "New Service Request";
    content = canCreateRequest ? (
      <RequestCreatePage navigate={navigate} />
    ) : (
      <UnauthorizedPage navigate={navigate} />
    );
  } else if (path === "/requests") {
    title = role === "COORDINATOR" ? "Service Queue" : role === "TECHNICIAN" ? "My Assigned Work" : "Service Requests";
    content = <RequestsPage navigate={navigate} />;
  } else if (requestMatch) {
    title = "Request Details";
    content = (
      <RequestDetailPage requestId={requestMatch.id} navigate={navigate} />
    );
  } else if (path === "/customers/new") {
    title = "Register Customer";
    content = canManageCustomers ? (
      <CustomerFormPage navigate={navigate} />
    ) : (
      <UnauthorizedPage navigate={navigate} />
    );
  } else if (path === "/customers") {
    title = "Customers";
    content = canManageCustomers ? (
      <CustomersPage navigate={navigate} />
    ) : (
      <UnauthorizedPage navigate={navigate} />
    );
  } else if (customerMatch) {
    title = "Customer Details";
    content = canManageCustomers ? (
      <CustomerDetailPage customerId={customerMatch.id} navigate={navigate} />
    ) : (
      <UnauthorizedPage navigate={navigate} />
    );
  } else {
    title = role === "COORDINATOR" ? "Service Queue" : role === "TECHNICIAN" ? "My Assigned Work" : "Service Requests";
    content = <RequestsPage navigate={navigate} />;
  }

  return (
    <AppShell path={path} navigate={navigate} title={title}>
      {content}
    </AppShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <RouterView />
    </AuthProvider>
  );
}
