/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { AuthProvider } from './context/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { AiInsightDrawer } from './components/AiInsightDrawer';
import { AuthModal } from './components/auth/AuthView';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { OverviewPage } from './pages/OverviewPage';
import { NationalExplorerPage } from './pages/NationalExplorerPage';
import { CommodityIntelligencePage } from './pages/CommodityIntelligencePage';
import { PriceTrendsPage } from './pages/PriceTrendsPage';
import { MarketComparisonPage } from './pages/MarketComparisonPage';
import { GeographicIntelligencePage } from './pages/GeographicIntelligencePage';
import { SeasonalAnalyticsPage } from './pages/SeasonalAnalyticsPage';
import { MarketClusteringPage } from './pages/MarketClusteringPage';
import { AnomalyDetectionPage } from './pages/AnomalyDetectionPage';
import { PricePredictionPage } from './pages/PricePredictionPage';
import { MspIntelligencePage } from './pages/MspIntelligencePage';
import { ArrivalsSupplyPage } from './pages/ArrivalsSupplyPage';
import { CommodityRelationshipsPage } from './pages/CommodityRelationshipsPage';
import { DataExplorationPage } from './pages/DataExplorationPage';
import { DataQualityCenterPage } from './pages/DataQualityCenterPage';
import { MlLaboratoryPage } from './pages/MlLaboratoryPage';
import { ReportsExportsPage } from './pages/ReportsExportsPage';
import { AboutPage } from './pages/AboutPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { AccountPage } from './pages/AccountPage';

const ActiveRouteView: React.FC = () => {
  const { activePage } = useApp();

  switch (activePage) {
    case 'overview':
      return <OverviewPage />;
    case 'national-explorer':
      return <NationalExplorerPage />;
    case 'commodity-intelligence':
      return <CommodityIntelligencePage />;
    case 'price-trends':
      return <PriceTrendsPage />;
    case 'market-comparison':
      return <MarketComparisonPage />;
    case 'geographic-intelligence':
      return <GeographicIntelligencePage />;
    case 'seasonal-analytics':
      return <SeasonalAnalyticsPage />;
    case 'market-clustering':
      return <MarketClusteringPage />;
    case 'anomaly-detection':
      return <AnomalyDetectionPage />;
    case 'price-prediction':
      return <PricePredictionPage />;
    case 'msp-intelligence':
      return <MspIntelligencePage />;
    case 'arrivals-supply':
      return <ArrivalsSupplyPage />;
    case 'commodity-relationships':
      return <CommodityRelationshipsPage />;
    case 'data-exploration':
      return <DataExplorationPage />;
    case 'data-quality':
      return <DataQualityCenterPage />;
    case 'ml-laboratory':
      return <MlLaboratoryPage />;
    case 'reports-exports':
      return <ReportsExportsPage />;
    case 'about':
      return <AboutPage />;
    case 'workspace':
      return (
        <ProtectedRoute title="Sign in to view your Saved Commodities, Mandis, Watchlists, and Comparisons">
          <WorkspacePage />
        </ProtectedRoute>
      );
    case 'account':
      return (
        <ProtectedRoute title="Sign in or create an account to manage your MandiPulse profile and preferences">
          <AccountPage />
        </ProtectedRoute>
      );
    default:
      return <OverviewPage />;
  }
};

export default function App() {
  return (
    <AppProvider>
      <AuthProvider>
        <AppShell>
          <ActiveRouteView />
        </AppShell>
        <AiInsightDrawer />
        <AuthModal />
      </AuthProvider>
    </AppProvider>
  );
}
