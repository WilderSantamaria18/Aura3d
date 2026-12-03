import React, { useEffect, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import { socketService, type AdminMetrics } from '../../services/socketService';
import { usePlayerStore } from '../../stores/playerStore';
import { NotificationBell, type AdminNotification } from './NotificationBell';
import { UserManagement, type AdminUserRecord } from './UserManagement';
import { SessionAnalytics, type AdminSessionRecord } from './SessionAnalytics';
import { PerformanceMonitor, type PerformanceStats } from './PerformanceMonitor';
import {
  Users,
  Video,
  Activity,
  Flame,
  Music,
  TrendingUp,
  RefreshCw,
  LogOut,
  Radio,
  Sparkles,
  LayoutDashboard,
  Cpu,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement);

interface AdminDashboardProps {
  onLogout: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onLogout }) => {
  const { intensityScore, detectedGenre, vrMode, currentTrack } = usePlayerStore(useShallow((s) => ({ intensityScore: s.intensityScore, detectedGenre: s.detectedGenre, vrMode: s.vrMode, currentTrack: s.currentTrack })));
  const [activeTab, setActiveTab] = useState<'dashboard' | 'users' | 'sessions' | 'performance'>('dashboard');

  const [metrics, setMetrics] = useState<AdminMetrics>(() =>
    socketService.getFallbackMetrics(intensityScore, detectedGenre, vrMode, currentTrack?.title || '')
  );
  const [usersList, setUsersList] = useState<AdminUserRecord[]>([]);
  const [sessionsList, setSessionsList] = useState<AdminSessionRecord[]>([]);
  const [performanceStats, setPerformanceStats] = useState<PerformanceStats>({
    clientFPS: 60,
    clientLatencyMs: 16,
    serverMemoryMB: 48,
    serverUptimeSeconds: 14280,
    activeSocketsCount: 1,
    audioProcessingTimeMs: 0.15,
    gpuLoadEstimate: 'Hardware Accelerated WebGL2',
  });
  const [notifications, setNotifications] = useState<AdminNotification[]>([
    {
      id: 'n_1',
      type: 'success',
      title: 'Servidor Operacional',
      message: 'Canal WebSocket y backend conectados correctamente.',
      timestamp: new Date().toISOString(),
      read: false,
    },
    {
      id: 'n_2',
      type: 'info',
      title: 'Clasificador DSP Activo',
      message: 'DSP FFT clasificando géneros espectrales en tiempo real.',
      timestamp: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
      read: true,
    },
  ]);

  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date>(new Date());

  // Load secondary data
  const loadData = async () => {
    setLastRefreshed(new Date());
    const [fetchedUsers, fetchedSessions, fetchedPerf] = await Promise.all([
      socketService.fetchUsers(),
      socketService.fetchSessions(),
      socketService.fetchPerformance(),
    ]);
    setUsersList(fetchedUsers);
    setSessionsList(fetchedSessions);
    setPerformanceStats(fetchedPerf);
  };

  useEffect(() => {
    loadData();

    // 1. Subscribe to WebSocket Live Broadcasts
    const unsubscribeMetrics = socketService.subscribeAdminMetrics((liveMetrics) => {
      setMetrics(liveMetrics);
      setIsLiveConnected(true);
      setLastRefreshed(new Date());
    });

    const unsubscribeNotifications = socketService.subscribeNotifications((notif) => {
      setNotifications((prev) => [notif, ...prev]);
    });

    // 2. Report own active session to socket
    socketService.reportSession({
      currentTrack: currentTrack?.title || 'Explorando Visualizador 3D',
      artist: currentTrack?.artist || 'Auralis',
      genre: detectedGenre,
      score: intensityScore,
      hasCamera: vrMode,
    });

    // 3. Periodic refresh of live telemetry every 3 seconds
    const interval = setInterval(() => {
      socketService.fetchPerformance().then((p) => setPerformanceStats(p));
      if (!isLiveConnected) {
        setMetrics(
          socketService.getFallbackMetrics(
            intensityScore,
            detectedGenre,
            vrMode,
            currentTrack?.title || ''
          )
        );
      }
    }, 3000);

    return () => {
      unsubscribeMetrics();
      unsubscribeNotifications();
      clearInterval(interval);
    };
  }, [intensityScore, detectedGenre, vrMode, currentTrack, isLiveConnected]);

  // Notifications handlers
  const handleMarkAsRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };
  const handleMarkAllAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };
  const handleClearAll = () => {
    setNotifications([]);
  };

  // CSV Export handlers
  const handleExportUsers = () => {
    socketService.exportCSV('users', usersList);
  };
  const handleExportSessions = () => {
    socketService.exportCSV('sessions', sessionsList);
  };

  // ── Top 5 Songs Bar Chart Data ────────────────────────────────────────────
  const barChartData = {
    labels: metrics.topSongs.map((s) => s.title.substring(0, 18)),
    datasets: [
      {
        label: 'Reproducciones',
        data: metrics.topSongs.map((s) => s.count),
        backgroundColor: [
          'rgba(248, 250, 252, 0.85)',
          'rgba(203, 213, 225, 0.78)',
          'rgba(148, 163, 184, 0.72)',
          'rgba(100, 116, 139, 0.72)',
          'rgba(56, 189, 248, 0.72)',
        ],
        borderColor: ['#f8fafc', '#cbd5e1', '#94a3b8', '#64748b', '#38bdf8'],
        borderWidth: 1,
        borderRadius: 6,
      },
    ],
  };

  const barChartOptions = {
    indexAxis: 'y' as const,
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: 'rgba(8, 11, 20, 0.96)',
        titleColor: '#ffffff',
        bodyColor: '#e2e8f0',
        borderColor: 'rgba(255, 255, 255, 0.14)',
        borderWidth: 1,
        padding: 10,
      },
    },
    scales: {
      x: {
        grid: { color: 'rgba(255, 255, 255, 0.05)' },
        ticks: { color: 'rgba(255, 255, 255, 0.5)', font: { family: 'monospace' } },
      },
      y: {
        grid: { display: false },
        ticks: { color: '#ffffff', font: { family: 'monospace', weight: 'bold' as const } },
      },
    },
  };

  // ── Genres Doughnut Chart Data ────────────────────────────────────────────
  const doughnutData = {
    labels: metrics.genreDistribution.map((g) => g.genre),
    datasets: [
      {
        data: metrics.genreDistribution.map((g) => g.count),
        backgroundColor: [
          '#f8fafc',
          '#cbd5e1',
          '#94a3b8',
          '#64748b',
          '#38bdf8',
          '#e2c889',
          '#34c759',
        ],
        borderColor: '#06080f',
        borderWidth: 2,
        hoverOffset: 4,
      },
    ],
  };

  const doughnutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'right' as const,
        labels: {
          color: 'rgba(255, 255, 255, 0.8)',
          font: { family: 'monospace', size: 10 },
          boxWidth: 12,
          padding: 8,
        },
      },
      tooltip: {
        backgroundColor: 'rgba(8, 11, 20, 0.96)',
        titleColor: '#ffffff',
        bodyColor: '#e2e8f0',
        borderColor: 'rgba(255, 255, 255, 0.14)',
        borderWidth: 1,
      },
    },
    cutout: '68%',
  };

  return (
    <div className="space-y-4 font-mono text-white select-none">
      {/* ── Top Bar Header ── */}
      <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl ios-glass-tile flex items-center justify-center text-white/90">
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold tracking-wider flex items-center gap-2">
              AURALIS 3D • PANEL DE ADMINISTRACIÓN
              <span className="text-[9px] px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 flex items-center gap-1.5 font-bold uppercase tracking-wider">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isLiveConnected ? 'bg-emerald-400 animate-pulse' : 'bg-yellow-400'
                  }`}
                />
                {isLiveConnected ? 'WebSocket En Vivo' : 'Modo Sincronizado'}
              </span>
            </h2>
            <p className="text-[10px] text-white/40">
              Telemetría en tiempo real, gestión de usuarios y métricas verificadas
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] text-white/30 hidden sm:inline">
            {lastRefreshed.toLocaleTimeString()}
          </span>

          {/* Notifications Dropdown Bell */}
          <NotificationBell
            notifications={notifications}
            onMarkAsRead={handleMarkAsRead}
            onMarkAllAsRead={handleMarkAllAsRead}
            onClearAll={handleClearAll}
          />

          <button
            onClick={loadData}
            className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-white/70 hover:text-white border border-white/10 transition-all focus-visible:ring-1 focus-visible:ring-cyan-400"
            title="Refrescar métricas"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onLogout}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 text-xs font-bold uppercase tracking-wider transition-all focus-visible:ring-1 focus-visible:ring-red-400"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Cerrar Sesión</span>
          </button>
        </div>
      </div>

      {/* ── Navigation Tab Bar (Liquid Glass Segmented Pills) ── */}
      <div className="flex items-center gap-1.5 p-1 rounded-full liquify-segment-track overflow-x-auto scrollbar-none">
        {(
          [
            { id: 'dashboard', label: 'Resumen', icon: LayoutDashboard },
            { id: 'users', label: 'Usuarios', icon: Users },
            { id: 'sessions', label: 'Sesiones', icon: Music },
            { id: 'performance', label: 'Sistema', icon: Cpu },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 min-w-fit flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ios-press whitespace-nowrap ${
                isActive
                  ? 'ios-pill-active'
                  : 'text-white/65 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ── Tab Content ── */}
      {activeTab === 'dashboard' && (
        <div className="space-y-4">
          {/* ── Resumen numérico hairline (sin tarjetas neón) ── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl liquify-card flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between text-white/55 text-[11px] font-medium">
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-white/75" />
                  Usuarios activos
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-[#34c759]" />
              </div>
              <span className="font-aesthetic text-3xl font-bold text-white tracking-tight tabular-nums">
                {metrics.activeUsersCount}
              </span>
              <span className="text-[11px] text-white/45">Conexiones en vivo</span>
            </div>

            <div className="p-4 rounded-2xl liquify-card flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between text-white/55 text-[11px] font-medium">
                <span className="flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-white/75" />
                  Cámaras activas
                </span>
                <span className="font-mono text-[10.5px] text-white/65 tabular-nums">
                  {Math.round((metrics.camerasActiveCount / Math.max(1, metrics.activeUsersCount)) * 100)}%
                </span>
              </div>
              <span className="font-aesthetic text-3xl font-bold text-white tracking-tight tabular-nums">
                {metrics.camerasActiveCount}
              </span>
              <span className="text-[11px] text-white/45">Tracking activo</span>
            </div>

            <div className="p-4 rounded-2xl liquify-card flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between text-white/55 text-[11px] font-medium">
                <span className="flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-white/75" />
                  Score promedio
                </span>
                <Flame className="w-3.5 h-3.5 text-white/50" />
              </div>
              <span className="font-aesthetic text-3xl font-bold text-white tracking-tight tabular-nums">
                {metrics.averageScore}{' '}
                <span className="text-xs text-white/40 font-mono font-normal">/100</span>
              </span>
              <span className="text-[11px] text-white/45">Intensidad media</span>
            </div>

            <div className="p-4 rounded-2xl liquify-card flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between text-white/55 text-[11px] font-medium">
                <span className="flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-white/75" />
                  Reproducciones
                </span>
                <TrendingUp className="w-3.5 h-3.5 text-white/50" />
              </div>
              <span className="font-aesthetic text-3xl font-bold text-white tracking-tight tabular-nums">
                {metrics.totalSessionsCount}
              </span>
              <span className="text-[11px] text-white/45">Sesiones registradas</span>
            </div>
          </div>

          {/* ── Visual Analytics: 2 Charts Side-by-Side ── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="p-4 rounded-2xl liquify-card flex flex-col gap-2">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                <h3 className="text-xs font-semibold text-white/90 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-white/70" />
                  Top 5 pistas reproducidas
                </h3>
                <span className="text-[10.5px] text-white/45">Total plays</span>
              </div>
              <div className="h-48 w-full pt-1">
                <Bar data={barChartData} options={barChartOptions} />
              </div>
            </div>

            <div className="p-4 rounded-2xl liquify-card flex flex-col gap-2">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                <h3 className="text-xs font-semibold text-white/90 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-white/70" />
                  Distribución de géneros
                </h3>
                <span className="text-[10.5px] text-white/45">Análisis espectral</span>
              </div>
              <div className="h-48 w-full flex items-center justify-center pt-1">
                <Doughnut data={doughnutData} options={doughnutOptions} />
              </div>
            </div>
          </div>

          {/* ── Live Connected Users Table ── */}
          <div className="p-4 rounded-2xl liquify-card flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-white flex items-center gap-2">
                <Users className="w-3.5 h-3.5 text-white/75" />
                Usuarios y sesiones en vivo
              </h3>
              <span className="text-[11px] font-mono text-white/50 tabular-nums">
                {metrics.activeUsersList.length} conectados
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-white/[0.04] border-b border-white/[0.08] text-white/55 text-[10.5px] uppercase tracking-wider font-semibold">
                    <th className="p-3">Usuario</th>
                    <th className="p-3">Canción actual</th>
                    <th className="p-3">Género</th>
                    <th className="p-3">Score</th>
                    <th className="p-3">Cámara</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {metrics.activeUsersList.map((user, idx) => (
                    <tr key={user.socketId || idx} className="hover:bg-white/[0.04] transition-colors">
                      <td className="p-3 font-semibold text-white flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-white/75" />
                        <span>{user.username}</span>
                      </td>
                      <td className="p-3 text-white/70">{user.currentTrack}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.08] border border-white/[0.12] text-white/85">
                          {user.genre}
                        </span>
                      </td>
                      <td className="p-3 font-mono font-semibold tabular-nums text-white/90">
                        {user.score} / 100
                      </td>
                      <td className="p-3">
                        {user.hasCamera ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-200 border border-emerald-400/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#34c759]" />
                            Activa
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] bg-white/[0.05] text-white/45 border border-white/[0.08]">
                            Inactiva
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Users Tab ── */}
      {activeTab === 'users' && (
        <UserManagement users={usersList} onExportCSV={handleExportUsers} onRefresh={loadData} />
      )}

      {/* ── Sessions Tab ── */}
      {activeTab === 'sessions' && (
        <SessionAnalytics sessions={sessionsList} onExportCSV={handleExportSessions} />
      )}

      {/* ── Performance Tab ── */}
      {activeTab === 'performance' && <PerformanceMonitor stats={performanceStats} />}
    </div>
  );
};

export default AdminDashboard;
