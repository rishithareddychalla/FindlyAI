import { Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { AppLayout } from '@/layouts/AppLayout';
import { AdminDashboardPage } from '@/pages/AdminDashboardPage';
import { AuthPage } from '@/pages/AuthPage';
import { CampusMapPage } from '@/pages/CampusMapPage';
import { ConversationalReportPage } from '@/pages/ConversationalReportPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { DiscoverPage } from '@/pages/DiscoverPage';
import { ItemDetailPage } from '@/pages/ItemDetailPage';
import { LandingPage } from '@/pages/LandingPage';
import { MatchesListPage } from '@/pages/MatchesListPage';
import { MatchInvestigationPage } from '@/pages/MatchInvestigationPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { RecoveryPage } from '@/pages/RecoveryPage';
import { ReportFoundPage } from '@/pages/ReportFoundPage';
import { ReportLostPage } from '@/pages/ReportLostPage';
import { VerificationPage } from '@/pages/VerificationPage';

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/report/lost" element={<ReportLostPage />} />
            <Route path="/report/found" element={<ReportFoundPage />} />
            <Route path="/report/chat" element={<ConversationalReportPage />} />
            <Route path="/items/:id" element={<ItemDetailPage />} />
            <Route path="/matches" element={<MatchesListPage />} />
            <Route path="/matches/:id" element={<MatchInvestigationPage />} />
            <Route path="/verification/:sessionId" element={<VerificationPage />} />
            <Route path="/recovery" element={<RecoveryPage />} />
            <Route path="/map" element={<CampusMapPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/admin" element={<AdminDashboardPage />} />
          </Route>
        </Routes>
      </AuthProvider>
    </ThemeProvider>
  );
}
