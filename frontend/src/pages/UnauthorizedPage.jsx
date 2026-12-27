import { EmptyState } from "../components/EmptyState.jsx";

export function UnauthorizedPage({ navigate }) {
  return (
    <div className="card">
      <div className="card-body">
        <EmptyState
          title="Access restricted"
          description="Your staff role does not have permission to view this page or perform this action."
          action={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate("/requests")}
            >
              Return to workspace
            </button>
          }
        />
      </div>
    </div>
  );
}
