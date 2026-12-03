import { Link as RouterLink, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import RequireRole from './auth/RequireRole.jsx';
import EventPage from './pages/EventPage.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import MyTickets from './pages/MyTickets.jsx';
import Organizer from './pages/Organizer.jsx';
import Staff from './pages/Staff.jsx';

const LINKS = {
  attendee: [{ to: '/tickets', label: 'My tickets' }],
  organizer: [{ to: '/organizer', label: 'My events' }],
  staff: [{ to: '/staff', label: 'Check-in' }],
};

function NavBar() {
  const { user, logout } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
      <nav className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 lg:px-8">
        <RouterLink to="/" className="flex shrink-0 items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-950 text-sm font-black tracking-tight text-orange-400">
            G71
          </span>
          <span className="text-lg font-extrabold tracking-tight text-slate-950">
            Group 71 <span className="text-orange-500">Events</span>
          </span>
        </RouterLink>

        <div className="flex items-center gap-2 sm:gap-5">
          {user && LINKS[user.role]?.map((link) => (
            <RouterLink
              key={link.to}
              to={link.to}
              className="hidden text-sm font-semibold text-slate-600 transition hover:text-orange-600 sm:inline"
            >
              {link.label}
            </RouterLink>
          ))}

          {user ? (
            <>
              <span className="hidden text-sm text-slate-500 md:inline">
                {user.name} <span className="text-slate-300">/</span> {user.role}
              </span>
              <button
                type="button"
                onClick={logout}
                className="rounded-full border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 transition hover:border-slate-950 hover:bg-slate-950 hover:text-white"
              >
                Log out
              </button>
            </>
          ) : (
            <RouterLink
              to="/login"
              className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-orange-500"
            >
              Log in
            </RouterLink>
          )}
        </div>
      </nav>
    </header>
  );
}

function NotFound() {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center">
      <p className="text-sm font-bold uppercase tracking-[0.2em] text-orange-500">404</p>
      <h1 className="mt-3 text-2xl font-extrabold text-slate-950">Page not found</h1>
      <RouterLink to="/" className="mt-5 inline-block font-bold text-orange-600 hover:text-orange-700">
        Back to events
      </RouterLink>
    </div>
  );
}

export default function App() {
  const { expired } = useAuth();

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-slate-900">
      <NavBar />
      {expired && (
        <div role="status" className="mx-auto mt-5 max-w-7xl px-5 lg:px-8">
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
            Your session ended. Please log in again.
          </div>
        </div>
      )}
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/events/:id" element={<EventPage />} />
          <Route path="/login" element={<Login />} />
          <Route path="/tickets" element={<RequireRole roles={['attendee']}><MyTickets /></RequireRole>} />
          <Route path="/organizer" element={<RequireRole roles={['organizer']}><Organizer /></RequireRole>} />
          <Route path="/staff" element={<RequireRole roles={['staff']}><Staff /></RequireRole>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="mt-20 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-8 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <span className="font-bold text-slate-800">Group 71 Event Ticketing</span>
          <span>Find your next experience.</span>
        </div>
      </footer>
    </div>
  );
}
