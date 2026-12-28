import { Link } from 'react-router-dom';
import { BarChart3, Home } from 'lucide-react';
import BrandMark from '../components/BrandMark';

/** 404：编辑感“走丢的一页” */
export default function NotFoundPage() {
  return (
    <section className="ui-page nf-page" aria-labelledby="nf-title">
      <div className="nf-card panel">
        <div className="nf-art" aria-hidden="true">
          <span className="nf-arc nf-arc--a" />
          <span className="nf-arc nf-arc--b" />
          <span className="nf-spark nf-spark--a" />
          <span className="nf-spark nf-spark--b" />
          <span className="nf-404 num">404</span>
          <span className="nf-page-sheet nf-page-sheet--back" />
          <span className="nf-page-sheet nf-page-sheet--front">
            <span className="nf-page-lines">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span className="nf-bookmark" />
          </span>
          <span className="nf-mark">
            <BrandMark size={44} />
          </span>
        </div>

        <div className="nf-body">
          <p className="eyebrow">PAGE NOT FOUND</p>
          <h1 id="nf-title" className="nf-title">
            这一页走丢了
          </h1>
          <p className="nf-desc">
            你访问的页面可能已经合上，或者这个链接从未写进目录。别担心，你的书架、进度和笔记都还好好地待在原处。
          </p>
          <div className="nf-actions">
            <Link to="/" className="btn btn-primary btn-lg">
              <Home aria-hidden="true" />
              返回书库
            </Link>
            <Link to="/stats" className="btn btn-secondary btn-lg">
              <BarChart3 aria-hidden="true" />
              查看阅读报告
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
