import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { LoadingGrid } from '../ui/Common';
import { AuthPanel } from './AuthView';

export const ProtectedRoute: React.FC<{
  title?: string;
  children: React.ReactNode;
}> = ({ title = 'Sign in to access your MandiPulse Workspace', children }) => {
  const { user, loading, recoveryMode } = useAuth();

  if (loading) {
    return <LoadingGrid rows={2} />;
  }

  if (!user || recoveryMode) {
    return (
      <div className="py-6">
        <AuthPanel initialMode={recoveryMode ? 'reset' : 'login'} reason={recoveryMode ? null : title} />
      </div>
    );
  }

  return <>{children}</>;
};
