import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { RealtimeProvider } from './context/RealtimeContext.jsx';
import Layout from './components/Layout.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import PlanGate from './components/PlanGate.jsx';
import DayClose from './pages/DayClose.jsx';
import WaiterView from './pages/WaiterView.jsx';
import Landing from './pages/Landing.jsx';
import { LoginPage, SignupPage } from './pages/AuthPages.jsx';
import Dashboard from './pages/Dashboard.jsx';
import KitchenDisplay from './pages/KitchenDisplay.jsx';
import TablesPOS from './pages/TablesPOS.jsx';
import DeliveryHub from './pages/DeliveryHub.jsx';
import BillingHistory from './pages/BillingHistory.jsx';
import RevenueAnalytics from './pages/RevenueAnalytics.jsx';
import MenuManager from './pages/MenuManager.jsx';
import QRStudio from './pages/QRStudio.jsx';
import CustomersPromos from './pages/CustomersPromos.jsx';
import SettingsSaaS from './pages/SettingsSaaS.jsx';
import PublicMenu from './pages/PublicMenu.jsx';
import PublicDelivery from './pages/PublicDelivery.jsx';
import PublicPay from './pages/PublicPay.jsx';
import SetupWizard from './pages/SetupWizard.jsx';
import { setPublicQrBaseUrl } from './lib/qr.js';

function ProtectedRoute({ children }) {
  const { user, restaurant, loading } = useAuth();
  React.useEffect(() => {
    if (restaurant?.public_qr_url !== undefined) {
      setPublicQrBaseUrl(restaurant.public_qr_url);
    }
  }, [restaurant?.public_qr_url]);
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f8f5f0] text-sm text-stone-500">
        Loading TableFlow workspace…
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  const [needsSetup, setNeedsSetup] = React.useState(false);

  React.useEffect(() => {
    fetch('/api/setup/status')
      .then((r) => r.json())
      .then((d) => setNeedsSetup(!!d?.needsSetup))
      .catch(() => {});
  }, []);

  return (
    <AuthProvider>
      <RealtimeProvider>
        <BrowserRouter>
          <ErrorBoundary>
          <Routes>
            {/* Public SaaS & Customer Routes */}
            <Route path="/" element={needsSetup ? <Navigate to="/setup" replace /> : <Landing />} />
            <Route path="/setup" element={<SetupWizard />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/menu/:slug" element={<PublicMenu />} />
            <Route path="/order/:slug" element={<PublicDelivery />} />
            <Route path="/pay/:billId" element={<PublicPay />} />

            {/* Authenticated Restaurant Workspace */}
            <Route
              path="/app"
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Dashboard />} />
              <Route path="tables" element={<TablesPOS />} />
              <Route path="waiter" element={<WaiterView />} />
              <Route path="kitchen" element={<PlanGate feature="kitchen" featureLabel="Kitchen Display"><KitchenDisplay /></PlanGate>} />
              <Route path="delivery" element={<PlanGate feature="delivery" featureLabel="Delivery & Pickup"><DeliveryHub /></PlanGate>} />
              <Route path="billing" element={<BillingHistory />} />
              <Route path="day-close" element={<DayClose />} />
              <Route path="revenue" element={<PlanGate feature="revenue" featureLabel="Revenue & Expenses"><RevenueAnalytics /></PlanGate>} />
              <Route path="menu" element={<MenuManager />} />
              <Route path="qr-studio" element={<QRStudio />} />
              <Route path="customers" element={<PlanGate feature="customers" featureLabel="Customers & Promos"><CustomersPromos /></PlanGate>} />
              <Route path="settings" element={<SettingsSaaS />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </ErrorBoundary>
        </BrowserRouter>
      </RealtimeProvider>
    </AuthProvider>
  );
}
