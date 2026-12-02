import { Component, Suspense } from "react";
import type { ReactNode } from "react";

interface PageBoundaryProps {
  children: ReactNode;
  resetKey: string;
}

/** Keep a slow or failed page from blanking the rest of the app. */
export default class PageBoundary extends Component<
  PageBoundaryProps,
  { failed: boolean; resetKey: string }
> {
  state = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: PageBoundaryProps,
    state: { resetKey: string },
  ) {
    return props.resetKey === state.resetKey
      ? null
      : { failed: false, resetKey: props.resetKey };
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="page stack" role="alert">
          <h1 className="page-title">This page could not load</h1>
          <p className="muted">
            Reload the page to try again. If you were editing, your unsaved
            changes may need to be entered again.
          </p>
          <div className="row gap-2">
            <button
              type="button"
              className="btn-primary"
              onClick={() => window.location.reload()}
            >
              Reload page
            </button>
            <a className="btn-secondary" href="/app">
              Back to dashboard
            </a>
          </div>
        </section>
      );
    }

    return (
      <Suspense
        fallback={
          <div className="page" role="status" aria-live="polite">
            <p className="muted">Loading page…</p>
          </div>
        }
      >
        {this.props.children}
      </Suspense>
    );
  }
}
