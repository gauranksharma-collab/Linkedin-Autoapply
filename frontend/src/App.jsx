import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { StatsProvider, useStats } from "./context/StatsContext";
import { ToastProvider } from "./components/Toast";
import ProtectedRoute from "./components/ProtectedRoute";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Setup from "./pages/Setup";
import Dashboard from "./pages/Dashboard";
import Jobs from "./pages/Jobs";
import Inbox from "./pages/Inbox";
import ApplicationHistory from "./pages/ApplicationHistory";
import Profile from "./pages/Profile";
import Preferences from "./pages/Preferences";
import Answers from "./pages/Answers";
import Settings from "./pages/Settings";
import LinkedInConnect from "./pages/LinkedInConnect";

// Brand-new accounts land in the setup wizard instead of an empty dashboard.
function Home() {
  const { stats } = useStats();
  if (stats && !stats.onboardingCompleted && !stats.setup.resume && !stats.setup.targeting) {
    return <Navigate to="/setup" replace />;
  }
  return <Dashboard />;
}

const PAGES = [
  ["/", <Home key="home" />],
  ["/setup", <Setup key="setup" />],
  ["/jobs", <Jobs key="jobs" />],
  ["/inbox", <Inbox key="inbox" />],
  ["/history", <ApplicationHistory key="history" />],
  ["/profile", <Profile key="profile" />],
  ["/preferences", <Preferences key="preferences" />],
  ["/answers", <Answers key="answers" />],
  ["/settings", <Settings key="settings" />],
  ["/linkedin", <LinkedInConnect key="linkedin" />],
];

function AppShell({ children }) {
  return (
    <ProtectedRoute>
      <StatsProvider>
        <Layout>{children}</Layout>
      </StatsProvider>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            {PAGES.map(([path, element]) => (
              <Route key={path} path={path} element={<AppShell>{element}</AppShell>} />
            ))}
            {/* old links */}
            <Route path="/pending" element={<Navigate to="/inbox" replace />} />
            <Route path="/questions" element={<Navigate to="/answers" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
