import { Toaster } from "@/components/ui/toaster"
import { pagesConfig } from './pages.config'
import { Component, Suspense } from 'react';
import { HashRouter as Router, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import BusinessAccessGate from './components/auth/BusinessAccessGate';
import { AuthProvider } from './lib/authContext';
import AuthModal from './components/auth/AuthModal';
import { IconTooltipProvider } from './components/IconTooltipButton';

const { Pages, Layout, mainPage } = pagesConfig;
const mainPageKey = mainPage ?? Object.keys(Pages)[0];
const MainPage = mainPageKey ? Pages[mainPageKey] : <></>;
const businessOnlyPages = new Set(["FloorPlanVisualizer", "AIGenerate", "ReferenceCanvas"]);
const PageLoading = () => <div className="grid min-h-[55vh] place-items-center text-sm text-stone-500">頁面載入中...</div>;

class RouteErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto grid min-h-[60vh] max-w-xl place-items-center px-4 py-12">
          <div className="w-full rounded-lg border border-rose-200 bg-white p-6 text-center shadow-sm">
            <h1 className="text-lg font-bold text-stone-900">頁面載入發生異常</h1>
            <p className="mt-2 text-sm text-stone-600">
              可能因版本剛更新或元件暫時發生錯誤。請重新整理頁面或返回首頁再試一次。
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800"
              >
                重新整理頁面
              </button>
              <Link
                to="/"
                onClick={() => this.setState({ error: null })}
                className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                返回首頁
              </Link>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const LayoutWrapper = ({ children, currentPageName }) => Layout ?
  <Layout currentPageName={currentPageName}>{children}</Layout>
  : <>{children}</>;

const LegacyFreeCanvasRedirect = () => {
  const location = useLocation();
  return <Navigate to={`/ReferenceCanvas${location.search}`} replace />;
};

const LocalApp = () => {
  const location = useLocation();
  const resetKey = `${location.pathname}${location.search}`;
  return (
    <Routes>
      <Route path="/" element={
        <LayoutWrapper currentPageName={mainPageKey}>
          <RouteErrorBoundary resetKey={resetKey}>
            <Suspense fallback={<PageLoading />}><MainPage /></Suspense>
          </RouteErrorBoundary>
        </LayoutWrapper>
      } />
      <Route path="/FreeCanvas" element={<LegacyFreeCanvasRedirect />} />
      <Route path="/StyleTestz/*" element={<Navigate to="/StyleTest" replace />} />
      {Object.entries(Pages).map(([path, Page]) => (
        <Route
          key={path}
          path={`/${path}`}
          element={
            <LayoutWrapper currentPageName={path}>
              <RouteErrorBoundary resetKey={resetKey}>
                <Suspense fallback={<PageLoading />}>{businessOnlyPages.has(path) ? <BusinessAccessGate allowSingleProposal={path === "ReferenceCanvas"}><Page /></BusinessAccessGate> : <Page />}</Suspense>
              </RouteErrorBoundary>
            </LayoutWrapper>
          }
        />
      ))}
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};


function App() {
  return (
    <Router>
      <IconTooltipProvider delayDuration={150}>
        <AuthProvider>
          <LocalApp />
          <AuthModal />
          <Toaster />
        </AuthProvider>
      </IconTooltipProvider>
    </Router>
  )
}

export default App
