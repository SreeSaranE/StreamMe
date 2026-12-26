import { Link } from '../router.tsx';

export default function NotFoundPage() {
  return (
    <div className="page">
      <div className="empty-state">
        <h2>Page not found</h2>
        <p>That address does not exist.</p>
        <Link to="/" className="btn btn-pri">
          Back to Home
        </Link>
      </div>
    </div>
  );
}
