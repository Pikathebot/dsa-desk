import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import '@fontsource-variable/fraunces'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './style.css'

/** Shows what went wrong instead of a blank window. */
class ErrorScreen extends Component<{ children: ReactNode }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError = (error: Error) => ({ error })
  render() {
    if (!this.state.error) return this.props.children
    return (
      <main>
        <h1>Something went wrong</h1>
        <p>Your data is safe. {this.state.error.message}</p>
        <button onClick={() => location.reload()}>Reload</button>
      </main>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorScreen>
    <App />
  </ErrorScreen>
)
