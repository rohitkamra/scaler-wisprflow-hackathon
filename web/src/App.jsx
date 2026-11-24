import Home from './pages/Home.jsx';
import Elder from './pages/Elder.jsx';
import Family from './pages/Family.jsx';
import Setup from './pages/Setup.jsx';
import Demo from './pages/Demo.jsx';

export default function App() {
  const p = window.location.pathname.replace(/\/+$/, '') || '/';
  if (p === '/elder') return <Elder />;
  if (p === '/family/setup') return <Setup />;
  if (p === '/family') return <Family />;
  if (p === '/demo') return <Demo />;
  return <Home />;
}
