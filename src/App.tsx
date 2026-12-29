import { HashRouter, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { AppProvider } from './store/AppContext';
import ToastProvider from './components/ToastProvider';
import LibraryPage from './pages/LibraryPage';
import NotebookPage from './pages/NotebookPage';
import ReaderPage from './pages/ReaderPage';
import StatsPage from './pages/StatsPage';
import SettingsPage from './pages/SettingsPage';
import NotFoundPage from './pages/NotFoundPage';

/**
 * 路由使用 HashRouter：
 * 最终产品会打包为 Android App（Capacitor）并作为 PWA / 静态站点部署，
 * Hash 路由可避免原生 WebView 与静态托管刷新子路径时出现 404。
 * 逻辑路径不变：/、/stats、/settings、/read/:bookId（实际地址形如 #/read/:bookId）。
 */
export default function App() {
  return (
    <HashRouter>
      <AppProvider>
        <ToastProvider>
          <Routes>
            {/* 阅读器全屏独立于外层 Layout */}
            <Route path="/read/:bookId" element={<ReaderPage />} />
            <Route element={<Layout />}>
              <Route path="/" element={<LibraryPage />} />
              <Route path="/notebook" element={<NotebookPage />} />
              <Route path="/stats" element={<StatsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </ToastProvider>
      </AppProvider>
    </HashRouter>
  );
}
