import { Routes, Route, BrowserRouter } from "react-router-dom";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import Inbox from "./pages/Inbox";
import LiveConsole from "./pages/LiveConsole";
import Studio from "./pages/Studio";
import Library from "./pages/Library";
import Autopilot from "./pages/Autopilot";
import Settings from "./pages/Settings";
import ThemeDemo from "./pages/ThemeDemo";
import Admin from "./pages/admin";
import NotFound from "./pages/NotFound";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Reset from "./pages/Reset";
import Legal from "./pages/Legal";
import Logout from "./pages/Logout";
import Discover from "./pages/Discover";
import Campaigns from "./pages/Campaigns";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/reset" element={<Reset />} />
        <Route path="/privacy" element={<Legal page="privacy" />} />
        <Route path="/terms" element={<Legal page="terms" />} />
        <Route
          path="/acceptable-use"
          element={<Legal page="acceptable-use" />}
        />
        <Route path="/logout" element={<Logout />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/app" element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="live" element={<LiveConsole />} />
          <Route path="discover" element={<Discover />} />
          <Route path="campaigns" element={<Campaigns />} />
          <Route path="studio" element={<Studio />} />
          <Route path="library" element={<Library />} />
          <Route path="autopilot" element={<Autopilot />} />
          <Route path="settings" element={<Settings />} />
          <Route path="theme" element={<ThemeDemo />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
