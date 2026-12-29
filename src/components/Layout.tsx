import { useEffect, useMemo } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowRight, BarChart3, Library, NotebookPen, Settings2, ShieldCheck } from 'lucide-react';
import { useApp } from '../store/AppContext';
import BrandMark from './BrandMark';
import BookCover from './BookCover';
import { displayPercent } from './ui-utils';
import { APP_VERSION_LABEL } from '../lib/version';

const NAV_ITEMS = [
  { to: '/', label: '书库', icon: Library, end: true },
  { to: '/notebook', label: '标注中心', icon: NotebookPen, end: false },
  { to: '/stats', label: '阅读报告', icon: BarChart3, end: false },
  { to: '/settings', label: '设置', icon: Settings2, end: false },
] as const;

function NavGlyph({ icon: Icon }: { icon: (typeof NAV_ITEMS)[number]['icon'] }) {
  return <Icon aria-hidden="true" focusable="false" />;
}

/**
 * 应用外框：桌面左侧 248px 固定侧栏（品牌 / 导航 / 当前在读或本地优先说明），
 * 移动端顶部品牌栏 + 底部固定 Tab 栏（适配 safe-area-inset-bottom）。
 */
export default function Layout() {
  const location = useLocation();
  const { ready, books, progress } = useApp();

  // 路由切换时回到顶部
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [location.pathname]);

  const readingBook = useMemo(() => {
    let best: { book: (typeof books)[number]; pct: number; lastReadAt: number } | null = null;
    for (const book of books) {
      const p = progress[book.id];
      if (!p) continue;
      const finished = Boolean(p.finishedAt) || p.percent >= 99.5;
      if (finished || p.percent <= 0) continue;
      const lastReadAt = p.lastReadAt || book.lastOpenedAt || 0;
      if (!best || lastReadAt > best.lastReadAt) best = { book, pct: p.percent, lastReadAt };
    }
    return best;
  }, [books, progress]);

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="侧边栏">
        <Link to="/" className="brand-lockup" aria-label="Read I.N.G 首页">
          <BrandMark size={42} />
          <span className="brand-text">
            <span className="brand-name">Read I.N.G</span>
            <span className="brand-tag">读懂每一页 · READ DEEPLY</span>
          </span>
        </Link>

        <nav className="side-nav" aria-label="主导航">
          <span className="side-nav-label">浏览</span>
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => clsx('nav-item', isActive && 'is-active')}
            >
              <NavGlyph icon={item.icon} />
              <span>{item.label}</span>
              {item.to === '/' && ready && books.length > 0 ? (
                <span className="nav-badge" aria-label={`${books.length} 本藏书`}>
                  {books.length}
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          {readingBook ? (
            <Link
              to={`/read/${readingBook.book.id}`}
              className="now-reading"
              aria-label={`继续阅读《${readingBook.book.title}》，已读 ${displayPercent(readingBook.pct)}%`}
            >
              <BookCover book={readingBook.book} size="xs" className="now-reading-cover" />
              <span className="now-reading-body">
                <span className="now-reading-eyebrow">
                  <span className="live-dot" aria-hidden="true" />
                  正在读
                </span>
                <span className="now-reading-title">{readingBook.book.title}</span>
                <span className="now-reading-meta">
                  <span className="now-reading-bar" aria-hidden="true">
                    <span style={{ width: `${Math.min(100, readingBook.pct)}%` }} />
                  </span>
                  {displayPercent(readingBook.pct)}%
                </span>
              </span>
              <span className="now-reading-go" aria-hidden="true">
                <ArrowRight />
              </span>
            </Link>
          ) : (
            <div className="privacy-note">
              <span className="privacy-note-icon" aria-hidden="true">
                <ShieldCheck />
              </span>
              <div>
                <strong>本地优先，离线可读</strong>
                <p>书籍、笔记与统计只保存在这台设备，不上传云端。</p>
              </div>
            </div>
          )}
          <p className="sidebar-version">{APP_VERSION_LABEL} · 读懂每一页</p>
        </div>
      </aside>

      <div className="app-body">
        <header className="mobile-topbar">
          <Link to="/" className="brand-lockup" aria-label="Read I.N.G 首页">
            <BrandMark size={30} />
            <span className="brand-name">Read I.N.G</span>
          </Link>
          <span className="mobile-topbar-tag">
            <ShieldCheck aria-hidden="true" />
            本地优先
          </span>
        </header>

        <main className="app-main" id="main-content">
          <div className="ui-container">
            <Outlet />
          </div>
        </main>
      </div>

      <nav className="mobile-tabbar" aria-label="底部导航">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => clsx('tab-item', isActive && 'is-active')}
          >
            <span className="tab-icon">
              <NavGlyph icon={item.icon} />
            </span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
