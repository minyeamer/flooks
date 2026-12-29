import SearchMenu from './SearchMenu'
import { createRoot } from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './styles/global.css'
import App from './App'
import './styles/responsive.css'
import './styles/finish.css'

const viewport = window.visualViewport
if (viewport) {
  const adapt = () => {
    document.documentElement.style.setProperty('--visibleHeight', viewport.height + 'px')
  }
  adapt()
  viewport.addEventListener('resize', adapt)
}

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <SearchMenu />
  </>,
)
