import { createRoot } from 'react-dom/client'
import { PaipiangeRoot } from '../src/client/app/PaipiangeRoot'
import { ErrorBoundary } from '../src/client/app/ErrorBoundary'
import '../src/client/styles.css'

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary fallback={(_error, reset) => <main className="pa-root" data-theme="amber">
    <section className="pa-panel pa-large-empty"><h1>工作台暂时无法显示</h1>
      <button type="button" className="pa-secondary-button" onClick={reset}>重试</button></section>
  </main>}>
    <PaipiangeRoot />
  </ErrorBoundary>,
)
