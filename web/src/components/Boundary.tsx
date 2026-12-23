import { Component, type ReactNode } from 'react';

const RETRY_MS = 60_000;

/**
 * Keeps a crash in one part of the screen (a widget, a feature's screen, a sheet) from blanking the whole app.
 * It tries again by itself every minute, because nobody may be standing at the fridge to tap the button.
 * `fallback={null}` shows nothing in its place.
 */
export class Boundary extends Component<{ name: string; title?: string; fallback?: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  private timer?: ReturnType<typeof setTimeout>;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[%s] crashed', this.props.name, error);
    clearTimeout(this.timer);
    this.timer = setTimeout(this.retry, RETRY_MS);
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  retry = () => {
    clearTimeout(this.timer);
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <button className="empty-state" onClick={this.retry}>
        <span className="empty-title">{this.props.title ?? 'This'} isn’t working right now</span>
        <span className="empty-sub">Tap to try again</span>
      </button>
    );
  }
}
