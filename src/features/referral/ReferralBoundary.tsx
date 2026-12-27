import { Component, Suspense, type ReactNode } from 'react'

export class ReferralBoundary extends Component<{ children: ReactNode; onFailure?: () => void }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    this.props.onFailure?.()
  }

  render() {
    return this.state.failed ? null : <Suspense fallback={null}>{this.props.children}</Suspense>
  }
}
