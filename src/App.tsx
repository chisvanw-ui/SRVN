import { canAccessModule } from './domain/rbac';
import React, { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { OsProvider, useOs } from './store/OsContext';
import { WeatherProvider } from './store/WeatherContext';
import { FirebaseAuthProvider, useFirebaseAuth } from './store/FirebaseAuthContext';
import { AppErrorBoundary } from './components/ui/AppErrorBoundary';
import { AppShell } from './components/shell/AppShell';
import { AuthScreen } from './components/auth/AuthScreen';
import { DashboardModule } from './modules/DashboardModule';
import { CrmModule } from './modules/CrmModule';
import { PricingModule } from './modules/PricingModule';
import { QuotationsModule } from './modules/QuotationsModule';
import { ShipmentsModule } from './modules/ShipmentsModule';
import { ScheduleTrackingModule } from './modules/ScheduleTrackingModule';
import { FinanceModule } from './modules/FinanceModule';
import { BiModule } from './modules/BiModule';
import { TeamModule } from './modules/TeamModule';
import { DocumentsModule } from './modules/DocumentsModule';
import { AiAssistantModule } from './modules/AiAssistantModule';
import { AdminModule } from './modules/AdminModule';
import { ProfileModule } from './modules/ProfileModule';
import { EmailModule } from './modules/EmailModule';
import { SunriseConnectModule } from './components/connect/SunriseConnectModule';

import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AnimatedScreen, MOTION_EASE } from './components/ui/MotionPrimitives';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

const ModuleRouter: React.FC = () => {
  const { activeModule, setActiveModule, currentUser, syncCloudUser, reducedMotion } = useOs();
  const { authReady, authStatus, firebaseUser, profile } = useFirebaseAuth();

  useEffect(() => {
    if (authStatus === 'ACTIVE' && firebaseUser && profile?.uid === firebaseUser.uid) {
      syncCloudUser({
        uid: profile.uid,
        name: profile.displayName,
        email: firebaseUser.email || '',
        role: profile.role,
        departmentId: profile.departmentId,
        managerId: profile.managerId,
        title: profile.title,
        photoUrl: profile.photoUrl || firebaseUser.photoURL || undefined,
      });
    }
  }, [authStatus, firebaseUser, profile, syncCloudUser]);

  const cloudIdentityReady = authStatus === 'ACTIVE' && profile?.status === 'ACTIVE' && Boolean(firebaseUser && profile?.uid === firebaseUser.uid);
  const identitySynchronized = cloudIdentityReady && currentUser.id === profile?.uid && currentUser.role === profile?.role &&
    (currentUser.managerId || '') === (profile?.managerId || '');
  const isLoading = (!authReady && authStatus === 'LOADING') || (cloudIdentityReady && !identitySynchronized);
  const isCloudAuthenticated = cloudIdentityReady && identitySynchronized;

  useEffect(() => {
    if (cloudIdentityReady && profile && !canAccessModule(profile.role, activeModule)) setActiveModule('dashboard');
  }, [cloudIdentityReady, profile, activeModule, setActiveModule]);

  const renderModule = () => {
    if (!profile || !canAccessModule(profile.role, activeModule)) return <div role="alert">Bạn không có quyền truy cập / Access unavailable.</div>;
    switch (activeModule) {
      case 'dashboard':
        return <DashboardModule />;
      case 'crm':
        return <CrmModule />;
      case 'pricing':
        return <PricingModule />;
      case 'quotations':
        return <QuotationsModule />;
      case 'email':
        return <EmailModule />;
      case 'shipments':
        return <ShipmentsModule />;
      case 'tracking':
        return <ScheduleTrackingModule />;
      case 'finance':
        return <FinanceModule />;
      case 'bi':
        return <BiModule />;
      case 'team':
        return <TeamModule />;
      case 'connect':
        return <SunriseConnectModule />;
      case 'documents':
        return <DocumentsModule />;
      case 'ai':
        return <AiAssistantModule />;
      case 'admin':
        return <AdminModule />;
      case 'profile':
        return <ProfileModule />;
      default:
        return <DashboardModule />;
    }
  };

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <AnimatePresence mode="wait">
        {isLoading ? (
          <motion.div
            key="boot-loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: MOTION_EASE }}
            className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F2F3F5] dark:bg-[#09090B] text-[#4B5563] dark:text-zinc-300"
          >
            <Loader2 className="w-6 h-6 animate-spin text-[#2563EB] dark:text-[#60A5FA]" />
            <p className="text-xs font-medium">Đang kết nối hệ thống lưu trữ & xác thực Sunrise...</p>
          </motion.div>
        ) : !isCloudAuthenticated ? (
          <motion.div
            key="auth-screen"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: MOTION_EASE }}
          >
            <AuthScreen />
          </motion.div>
        ) : (
          <div key="app-shell">
            <AppShell>
              <AnimatedScreen key={activeModule} screenKey={activeModule}>
                {renderModule()}
              </AnimatedScreen>
            </AppShell>
          </div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
};

export default function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <FirebaseAuthProvider>
          <OsProvider>
            <WeatherProvider>
              <ModuleRouter />
            </WeatherProvider>
          </OsProvider>
        </FirebaseAuthProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
