import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';
import Login from './pages/Login';
import PosBilling from './pages/PosBilling';
import Parts from './pages/Parts';
import BlindAudit from './pages/BlindAudit';
import CashClosing from './pages/CashClosing';
import ActivityLogs from './pages/ActivityLogs';
import AiAssistant from './pages/AiAssistant';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route
            path="/pos"
            element={
              <ProtectedRoute>
                <AppShell title="POS Billing">
                  <PosBilling />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/inventory"
            element={
              <ProtectedRoute>
                <AppShell title="Spare Parts">
                  <Parts />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/blind-audit"
            element={
              <ProtectedRoute>
                <AppShell title="Blind Audit">
                  <BlindAudit />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/cash-closing"
            element={
              <ProtectedRoute>
                <AppShell title="Cash Closing">
                  <CashClosing />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/logs"
            element={
              <ProtectedRoute requireOwner>
                <AppShell title="Activity Logs">
                  <ActivityLogs />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/ai"
            element={
              <ProtectedRoute requireOwner>
                <AppShell title="AI Auditor">
                  <AiAssistant />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/pos" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
